<?php
/*
 * Tax Return Desk - the server side for a plain web folder (a NAS with a web server and PHP).
 *
 * The app's pages do the tax sums in the browser. This one file does the rest:
 *   - saves and loads your figures                      (data/return.php)
 *   - keeps your AI assistant settings and keys         (data/assistant.php)
 *   - fetches daily exchange rates and AI answers, so no key ever reaches a browser
 *
 * Every file in data/ starts with a line that stops PHP at once, so opening one in a
 * browser shows nothing. The folder also carries a rule that makes the web server refuse it.
 * Written to run on PHP 7.4 and anything newer.
 */

@ini_set('display_errors', '0');
define('APP_VERSION', '1.2');
define('DATA_DIR', __DIR__ . '/data');
define('GUARD', "<?php exit; ?>\n");

$HOME_NETWORK_ONLY = true;
$EXTRA_HOSTS = array();
$KEEP_DAILY_COPIES = 30;
if (is_readable(__DIR__ . '/config.php')) {
    include __DIR__ . '/config.php';
}

// ---------------------------------------------------------------- answering

function json_out($status, $obj)
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($obj, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function fail($status, $message, $extra = array())
{
    json_out($status, array_merge(array('message' => $message), $extra));
}

function body_raw()
{
    $raw = file_get_contents('php://input');
    return $raw === false ? '' : $raw;
}

function body_json()
{
    $v = json_decode(body_raw(), true);
    return is_array($v) ? $v : array();
}

// ---------------------------------------------------------------- who may ask

function is_home_address($ip, $serverIp)
{
    $ip = preg_replace('/^::ffff:(?=\d+\.)/i', '', trim($ip));
    if (!filter_var($ip, FILTER_VALIDATE_IP)) {
        return false;
    }
    // Private, loopback and link-local addresses are always "home".
    if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
        return true;
    }
    // IPv6 devices at home share the first half of the NAS's own address.
    $a = @inet_pton($ip);
    $b = @inet_pton($serverIp);
    return $a && $b && strlen($a) === 16 && strlen($b) === 16 && substr($a, 0, 8) === substr($b, 0, 8);
}

function visitor_is_home()
{
    global $HOME_NETWORK_ONLY;
    if ($HOME_NETWORK_ONLY === false) {
        return true;
    }
    $server = isset($_SERVER['SERVER_ADDR']) ? $_SERVER['SERVER_ADDR'] : '';
    $chain = array(isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '127.0.0.1');
    if (!empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $chain = array_merge($chain, explode(',', $_SERVER['HTTP_X_FORWARDED_FOR']));
    }
    foreach ($chain as $ip) {
        if (!is_home_address($ip, $server)) {
            return false;
        }
    }
    return true;
}

/* The name in the address bar must be the NAS's own address or a home-style name.
   This stops another website from reaching the app through a look-alike address. */
function host_name($value)
{
    $h = strtolower(trim((string) $value));
    $h = preg_replace('#^[a-z]+://#', '', $h);
    $h = preg_replace('#/.*$#', '', $h);
    if (substr($h, 0, 1) === '[') {
        return preg_replace('/\]:\d+$/', ']', $h);
    }
    return preg_replace('/:\d+$/', '', $h);
}

function host_ok()
{
    global $EXTRA_HOSTS;
    $h = host_name(isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : '');
    if ($h === '') {
        return false;
    }
    if (filter_var(trim($h, '[]'), FILTER_VALIDATE_IP)) {
        return true;
    }
    if (strpos($h, '.') === false || preg_match('/\.(local|lan|home|internal|home\.arpa)$/', $h)) {
        return true;
    }
    foreach ((array) $EXTRA_HOSTS as $extra) {
        if ($h === strtolower(trim((string) $extra))) {
            return true;
        }
    }
    return false;
}

function guard_request()
{
    if (!visitor_is_home()) {
        fail(403, 'This app only opens on your home network.');
    }
    if (!host_ok()) {
        fail(403, 'This address is not on the list of names the app answers to. Add it to EXTRA_HOSTS in config.php.');
    }
    // Requests started by another website are refused.
    $site = isset($_SERVER['HTTP_SEC_FETCH_SITE']) ? strtolower($_SERVER['HTTP_SEC_FETCH_SITE']) : '';
    if ($site === 'cross-site') {
        fail(403, 'Requests from other websites are not allowed.');
    }
    if (!empty($_SERVER['HTTP_ORIGIN']) && host_name($_SERVER['HTTP_ORIGIN']) !== host_name($_SERVER['HTTP_HOST'])) {
        fail(403, 'Requests from other websites are not allowed.');
    }
    $method = $_SERVER['REQUEST_METHOD'];
    if ($method !== 'GET' && $method !== 'HEAD') {
        $type = isset($_SERVER['CONTENT_TYPE']) ? strtolower($_SERVER['CONTENT_TYPE']) : '';
        if (strpos($type, 'application/json') !== 0) {
            fail(415, 'Send JSON.');
        }
    }
}

// ---------------------------------------------------------------- the data folder

function data_ready()
{
    if (!is_dir(DATA_DIR)) {
        @mkdir(DATA_DIR, 0700, true);
    }
    $rule = DATA_DIR . '/.htaccess';
    if (!is_file($rule)) {
        @file_put_contents($rule, "Require all denied\n");
    }
    return is_dir(DATA_DIR) && is_writable(DATA_DIR);
}

function data_path($name)
{
    return DATA_DIR . '/' . $name . '.php';
}

/* The text kept under a name (JSON), or null. */
function data_raw($name)
{
    $file = data_path($name);
    $raw = is_readable($file) ? @file_get_contents($file) : false;
    if ($raw === false || ($cut = strpos($raw, "\n")) === false) {
        return null;
    }
    return substr($raw, $cut + 1);
}

function data_read($name, $default = array())
{
    $raw = data_raw($name);
    if ($raw === null) {
        return $default;
    }
    $v = json_decode($raw, true);
    return is_array($v) ? $v : $default;
}

function data_write_raw($name, $json)
{
    if (!data_ready()) {
        return false;
    }
    $file = data_path($name);
    $tmp = $file . '.' . mt_rand() . '.tmp.php'; // .php so a half-written copy is never served as text
    if (@file_put_contents($tmp, GUARD . $json) === false) {
        return false;
    }
    @chmod($tmp, 0600);
    if (@rename($tmp, $file)) {
        clearstatcache(true, $file);
        return true;
    }
    @unlink($tmp);
    return false;
}

function data_write($name, $value)
{
    return data_write_raw($name, json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
}

function data_lock($name)
{
    if (!data_ready()) {
        return null;
    }
    $h = @fopen(DATA_DIR . '/lock-' . $name . '.php', 'c');
    if ($h) {
        @flock($h, LOCK_EX);
    }
    return $h;
}

function data_unlock($h)
{
    if ($h) {
        @flock($h, LOCK_UN);
        @fclose($h);
    }
}

// ---------------------------------------------------------------- your figures

/* Saved as {"updatedAt":"...","state":{...}} with the state kept exactly as the app sent it. */
function return_stamp($raw)
{
    return ($raw !== null && preg_match('/^\{"updatedAt":"([^"]+)"/', substr($raw, 0, 120), $m)) ? $m[1] : null;
}

function state_get()
{
    $raw = data_raw('return');
    if ($raw === null || return_stamp($raw) === null) {
        json_out(200, array('state' => null, 'updatedAt' => null));
    }
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo $raw;
    exit;
}

/* Once a day, before the first change, yesterday's figures are set aside as a safety copy. */
function keep_daily_copy($raw)
{
    global $KEEP_DAILY_COPIES;
    $keep = max(0, (int) $KEEP_DAILY_COPIES);
    if ($raw === null || $keep === 0) {
        return;
    }
    $today = DATA_DIR . '/return-copy-' . gmdate('Y-m-d') . '.php';
    if (is_file($today)) {
        return;
    }
    @file_put_contents($today, GUARD . $raw);
    @chmod($today, 0600);
    $copies = glob(DATA_DIR . '/return-copy-*.php');
    if (is_array($copies) && count($copies) > $keep) {
        sort($copies);
        foreach (array_slice($copies, 0, count($copies) - $keep) as $old) {
            @unlink($old);
        }
    }
}

function state_put()
{
    $raw = body_raw();
    if (strlen($raw) > 25 * 1024 * 1024) {
        fail(413, 'That is too much to save in one go.');
    }
    $v = json_decode($raw);
    if (!is_object($v) || !isset($v->years) || !is_object($v->years)) {
        fail(400, 'That does not look like a saved return.');
    }
    if (!data_ready()) {
        fail(500, 'The data folder on the NAS cannot be written to. Check the folder permissions.');
    }
    $lock = data_lock('return');
    $before = data_raw('return');
    $current = return_stamp($before);
    $base = isset($_GET['base']) ? (string) $_GET['base'] : '';
    // Opened on two devices? Refuse a save that started from an older copy, so nothing is silently overwritten.
    if ($base !== '' && $current !== null && $base !== $current) {
        data_unlock($lock);
        fail(409, 'These figures were changed on another device.', array('updatedAt' => $current));
    }
    keep_daily_copy($before);
    $now = microtime(true);
    $updatedAt = gmdate('Y-m-d\TH:i:s', (int) $now) . sprintf('.%03dZ', (int) (($now - floor($now)) * 1000));
    $ok = data_write_raw('return', '{"updatedAt":"' . $updatedAt . '","state":' . trim($raw) . '}');
    data_unlock($lock);
    if (!$ok) {
        fail(500, 'Could not save your figures on the NAS.');
    }
    json_out(200, array('updatedAt' => $updatedAt));
}

function export_backup()
{
    $saved = json_decode((string) data_raw('return'));
    $state = (is_object($saved) && isset($saved->state)) ? $saved->state : new stdClass();
    header('Content-Type: application/json');
    header('Content-Disposition: attachment; filename="tax-return-backup.json"');
    header('Cache-Control: no-store');
    echo json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

// ---------------------------------------------------------------- fetching from the internet

function dev_base($env, $default)
{
    $v = getenv($env); // only ever set on a developer's own computer, for testing
    return ($v !== false && $v !== '') ? rtrim($v, '/') : $default;
}

function http_prepare($url, $method, $headers, $body, $timeout)
{
    $c = curl_init($url);
    $plain = strpos($url, 'http://127.0.0.1') === 0; // test servers only
    curl_setopt($c, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($c, CURLOPT_CONNECTTIMEOUT, 15);
    curl_setopt($c, CURLOPT_TIMEOUT, $timeout);
    curl_setopt($c, CURLOPT_FOLLOWLOCATION, false);
    curl_setopt($c, CURLOPT_SSL_VERIFYPEER, true);
    curl_setopt($c, CURLOPT_SSL_VERIFYHOST, 2);
    curl_setopt($c, CURLOPT_PROTOCOLS, $plain ? (CURLPROTO_HTTPS | CURLPROTO_HTTP) : CURLPROTO_HTTPS);
    curl_setopt($c, CURLOPT_HTTPHEADER, $headers);
    if ($body !== null) {
        curl_setopt($c, CURLOPT_POSTFIELDS, $body);
    }
    return $c;
}

/* A plain request. Tries the NAS's own certificate list first, then a bundled cacert.pem if one is present. */
function http_send($method, $url, $headers = array(), $body = null, $timeout = 30)
{
    $out = array('status' => 0, 'body' => '', 'errno' => 0);
    if (!function_exists('curl_init')) {
        return $out;
    }
    foreach (array('', __DIR__ . '/cacert.pem') as $ca) {
        if ($ca !== '' && !is_readable($ca)) {
            continue;
        }
        $c = http_prepare($url, $method, $headers, $body, $timeout);
        curl_setopt($c, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($c, CURLOPT_ENCODING, '');
        if ($ca !== '') {
            curl_setopt($c, CURLOPT_CAINFO, $ca);
        }
        $res = curl_exec($c);
        $out = array('status' => (int) curl_getinfo($c, CURLINFO_HTTP_CODE), 'body' => $res === false ? '' : $res, 'errno' => curl_errno($c));
        unset($c);
        if ($res !== false || !in_array($out['errno'], array(35, 51, 58, 59, 60, 77, 83), true)) {
            break; // only a certificate problem is worth a second go
        }
    }
    return $out;
}

// ---------------------------------------------------------------- daily exchange rates

function fx_get()
{
    $isDate = function ($v) {
        return is_string($v) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $v);
    };
    $currencies = array();
    foreach (explode(',', strtoupper(isset($_GET['currencies']) ? (string) $_GET['currencies'] : '')) as $c) {
        if (preg_match('/^[A-Z]{3}$/', $c) && $c !== 'GBP' && !in_array($c, $currencies, true)) {
            $currencies[] = $c;
        }
    }
    $currencies = array_slice($currencies, 0, 6);
    $from = isset($_GET['from']) ? $_GET['from'] : null;
    $to = isset($_GET['to']) ? $_GET['to'] : null;
    if (!$currencies || !$isDate($from) || !$isDate($to)) {
        fail(400, 'Give currencies, from and to.');
    }
    $source = 'European Central Bank daily reference rates';
    $today = gmdate('Y-m-d');
    $start = gmdate('Y-m-d', strtotime($from . 'T00:00:00Z') - 10 * 86400); // room to fall back over weekends and holidays
    if ($start < '1999-01-04') {
        $start = '1999-01-04';
    }
    if ($to > $today) {
        $to = $today;
    }
    if ($start > $to) {
        json_out(200, array('rates' => new stdClass(), 'source' => $source));
    }
    $key = implode(',', $currencies) . '|' . $start . '|' . $to;
    $cache = data_read('fx-cache');
    if (isset($cache[$key]) && time() - (int) $cache[$key]['at'] < 6 * 3600) {
        json_out(200, array('rates' => (object) $cache[$key]['rates'], 'source' => $source));
    }
    $base = dev_base('TAXDESK_FX_BASE', 'https://api.frankfurter.dev');
    $r = http_send('GET', $base . '/v2/rates?from=' . $start . '&to=' . $to . '&base=GBP&quotes=' . implode(',', $currencies) . '&providers=ecb', array('Accept: application/json'), null, 15);
    $list = $r['status'] === 200 ? json_decode($r['body'], true) : null;
    if (!is_array($list)) {
        fail(502, 'Could not fetch exchange rates just now.');
    }
    $rates = array();
    foreach ($list as $row) {
        if (is_array($row) && !empty($row['date']) && !empty($row['quote']) && isset($row['rate']) && $row['rate'] > 0) {
            $rates[$row['date']][$row['quote']] = $row['rate'];
        }
    }
    if (count($cache) > 30) {
        $cache = array();
    }
    $cache[$key] = array('at' => time(), 'rates' => $rates);
    data_write('fx-cache', $cache);
    json_out(200, array('rates' => (object) $rates, 'source' => $source));
}

// ---------------------------------------------------------------- the AI assistant

function ai_names()
{
    return array('openai' => 'OpenAI', 'gemini' => 'Gemini');
}

/* Checked against the providers' model pages in December 2026. */
function ai_default_models()
{
    return array(
        'openai' => array(
            array('id' => 'gpt-6.2-sol', 'label' => 'GPT-6.2 Sol', 'hint' => 'Balanced. A good default.'),
            array('id' => 'gpt-6.3-astra', 'label' => 'GPT-6.3 Astra', 'hint' => 'Most capable. Costs the most.'),
            array('id' => 'gpt-6.1-terra', 'label' => 'GPT-6.1 Terra', 'hint' => 'Fast and cheaper.'),
            array('id' => 'gpt-6-luna', 'label' => 'GPT-6 Luna', 'hint' => 'Cheapest.'),
        ),
        'gemini' => array(
            array('id' => 'gemini-helium', 'label' => 'Gemini Helium', 'hint' => 'Fast and efficient. A good default.'),
            array('id' => 'gemini-4-neon', 'label' => 'Gemini Neon', 'hint' => 'Stronger, still quick.'),
            array('id' => 'gemini-4-carbon', 'label' => 'Gemini Carbon', 'hint' => 'Most capable. Costs the most.'),
        ),
    );
}

function ai_openai_base()
{
    return dev_base('TAXDESK_OPENAI_BASE', 'https://api.openai.com/v1');
}

function ai_gemini_base()
{
    return dev_base('TAXDESK_GEMINI_BASE', 'https://generativelanguage.googleapis.com');
}

function ai_valid_model($m)
{
    return is_string($m) && preg_match('/^[A-Za-z0-9][A-Za-z0-9_.:\-]{0,79}$/', $m) === 1;
}

function ai_load()
{
    $defaults = ai_default_models();
    $s = array(
        'provider' => 'openai',
        'models' => array('openai' => $defaults['openai'][0]['id'], 'gemini' => $defaults['gemini'][0]['id']),
        'depth' => 'quick', 'shareFigures' => false, 'keys' => array(),
    );
    $j = data_read('assistant');
    if (isset($j['provider']) && isset($s['models'][$j['provider']])) {
        $s['provider'] = $j['provider'];
    }
    foreach (array('openai', 'gemini') as $p) {
        if (isset($j['models'][$p]) && ai_valid_model($j['models'][$p])) {
            $s['models'][$p] = $j['models'][$p];
        }
        if (isset($j['keys'][$p]['k']) && is_string($j['keys'][$p]['k']) && $j['keys'][$p]['k'] !== '') {
            $s['keys'][$p] = array('k' => $j['keys'][$p]['k'], 'hint' => substr($j['keys'][$p]['k'], -4));
        }
    }
    if (isset($j['depth']) && $j['depth'] === 'thorough') {
        $s['depth'] = 'thorough';
    }
    $s['shareFigures'] = isset($j['shareFigures']) && $j['shareFigures'] === true;
    return $s;
}

/* What a browser is told. Keys never leave the NAS: only whether one is saved, and its last four characters. */
function ai_public($s)
{
    $keys = array();
    foreach (array('openai', 'gemini') as $p) {
        $keys[$p] = array('saved' => isset($s['keys'][$p]), 'hint' => isset($s['keys'][$p]) ? $s['keys'][$p]['hint'] : '', 'fromEnvironment' => false);
    }
    return array(
        'provider' => $s['provider'], 'models' => $s['models'], 'depth' => $s['depth'], 'shareFigures' => $s['shareFigures'],
        'keys' => $keys, 'ready' => isset($s['keys'][$s['provider']]), 'keyStorage' => 'nas', 'defaults' => ai_default_models(),
    );
}

function ai_settings_put()
{
    $b = body_json();
    $names = ai_names();
    $lock = data_lock('assistant');
    $s = ai_load();
    if (isset($b['provider']) && isset($names[$b['provider']])) {
        $s['provider'] = $b['provider'];
    }
    foreach (array('openai', 'gemini') as $p) {
        if (isset($b['models'][$p]) && ai_valid_model($b['models'][$p])) {
            $s['models'][$p] = $b['models'][$p];
        }
        if (isset($b['keys']) && is_array($b['keys']) && array_key_exists($p, $b['keys'])) {
            $k = $b['keys'][$p];
            if ($k === null) {
                unset($s['keys'][$p]);
            } elseif (is_string($k) && trim($k) !== '') {
                $key = trim($k);
                if (strlen($key) < 12 || strlen($key) > 400 || !preg_match('/^[\x21-\x7e]+$/', $key)) {
                    data_unlock($lock);
                    fail(400, 'That does not look like a valid ' . $names[$p] . ' key. Copy the whole key and paste it again.');
                }
                $s['keys'][$p] = array('k' => $key, 'hint' => substr($key, -4));
            }
        }
    }
    if (isset($b['depth']) && ($b['depth'] === 'quick' || $b['depth'] === 'thorough')) {
        $s['depth'] = $b['depth'];
    }
    if (isset($b['shareFigures']) && is_bool($b['shareFigures'])) {
        $s['shareFigures'] = $b['shareFigures'];
    }
    $stored = $s;
    foreach ($stored['keys'] as $p => $v) {
        $stored['keys'][$p] = array('k' => $v['k']);
    }
    $ok = data_write('assistant', $stored);
    data_unlock($lock);
    if (!$ok) {
        fail(500, 'Could not save the assistant settings on the NAS.');
    }
    json_out(200, ai_public($s));
}

function ai_scrub($s)
{
    $s = preg_replace('/\b(sk-|AIza|AQ\.)[A-Za-z0-9_*.\-]{6,}/', '[key]', (string) $s);
    return substr(trim(preg_replace('/\s+/', ' ', $s)), 0, 240);
}

/* Turns a provider's refusal into a plain message. Returns array(code, message). */
function ai_provider_error($p, $status, $body)
{
    $names = ai_names();
    $name = $names[$p];
    $msg = '';
    $code = '';
    $j = json_decode((string) $body, true);
    if (is_array($j)) {
        if (isset($j[0]) && is_array($j[0])) {
            $j = $j[0];
        }
        if (isset($j['error']) && is_array($j['error'])) {
            $e = $j['error'];
            $msg = isset($e['message']) ? (string) $e['message'] : '';
            foreach (array('code', 'status', 'type') as $f) {
                if (!empty($e[$f]) && is_scalar($e[$f])) {
                    $code = (string) $e[$f];
                    break;
                }
            }
        }
    }
    $all = strtolower($code . ' ' . $msg);
    if ($status === 401 || ($status === 403 && $p === 'openai' && !preg_match('/country|region|territory/', $all)) || preg_match('/api key not valid|api_key_invalid|invalid_api_key|incorrect api key|unauthenticated/', $all)) {
        return array('bad_key', $name . ' did not accept that key. Check it, then paste it again in Settings.');
    }
    if (preg_match('/insufficient_quota|insufficient.{0,12}(credit|fund|balance)|billing|credit balance/', $all)) {
        return array('no_credit', 'Your ' . $name . ' account has no credit left. Add credit on the ' . $name . ' billing page, then try again.');
    }
    if ($status === 429) {
        return array('rate_limit', $name . ' says you have hit a usage limit. Wait a minute and try again, or check your plan.');
    }
    if ($status === 404 || preg_match('/model.*(not found|does not exist|not supported)|model_not_found/', $all)) {
        return array('bad_model', 'That model is not available on your ' . $name . ' account. Pick another one in Settings.');
    }
    if ($status === 403) {
        return array('forbidden', $name . ' refused the request for this key. Check the key\'s permissions' . ($p === 'gemini' ? ' and that the Gemini API is enabled for it' : '') . '.');
    }
    if ($status >= 500) {
        return array('provider_down', $name . ' is having trouble right now. Try again in a moment.');
    }
    return array('provider', $name . ' could not answer that' . ($msg !== '' ? ': ' . ai_scrub($msg) : '.'));
}

function ai_network_error($p, $errno)
{
    $names = ai_names();
    if ($errno === 28) {
        return array('timeout', $names[$p] . ' took too long to answer. Try again.');
    }
    return array('network', 'Could not reach ' . $names[$p] . '. Check that the NAS has an internet connection and try again.');
}

/* Asks the provider which chat models this key can use. Also proves the key works. */
function ai_models_get()
{
    $names = ai_names();
    $defaults = ai_default_models();
    $p = isset($_GET['provider']) ? (string) $_GET['provider'] : '';
    if (!isset($names[$p])) {
        fail(400, 'Unknown provider.');
    }
    $s = ai_load();
    if (!isset($s['keys'][$p])) {
        json_out(200, array('ok' => false, 'code' => 'no_key', 'message' => 'Add your ' . $names[$p] . ' key first.', 'models' => $defaults[$p]));
    }
    $key = $s['keys'][$p]['k'];
    $r = $p === 'openai'
        ? http_send('GET', ai_openai_base() . '/models', array('Authorization: Bearer ' . $key), null, 20)
        : http_send('GET', ai_gemini_base() . '/v1beta/models?pageSize=1000', array('x-goog-api-key: ' . $key), null, 20);
    if ($r['status'] === 0) {
        $e = ai_network_error($p, $r['errno']);
        json_out(200, array('ok' => false, 'code' => $e[0], 'message' => $e[1], 'models' => $defaults[$p]));
    }
    if ($r['status'] < 200 || $r['status'] >= 300) {
        $e = ai_provider_error($p, $r['status'], $r['body']);
        json_out(200, array('ok' => false, 'code' => $e[0], 'message' => $e[1], 'models' => $defaults[$p]));
    }
    $j = json_decode($r['body'], true);
    $ids = array();
    if ($p === 'openai') {
        foreach ((isset($j['data']) && is_array($j['data'])) ? $j['data'] : array() as $m) {
            $id = isset($m['id']) ? (string) $m['id'] : '';
            if (preg_match('/^(gpt-|o\d)/', $id)) {
                $ids[] = $id;
            }
        }
    } else {
        foreach ((isset($j['models']) && is_array($j['models'])) ? $j['models'] : array() as $m) {
            $methods = (isset($m['supportedGenerationMethods']) && is_array($m['supportedGenerationMethods'])) ? $m['supportedGenerationMethods'] : array();
            $id = preg_replace('#^models/#', '', isset($m['name']) ? (string) $m['name'] : '');
            if (in_array('generateContent', $methods, true) && strpos($id, 'gemini-') === 0) {
                $ids[] = $id;
            }
        }
    }
    $skip = '/image|audio|tts|speech|transcri|realtime|live|embed|moderation|banana|omni|veo|lyria|genie|imagen|whisper|dall|sora|cyber|rosalind|search|codex|computer|instruct|aqa|robotics|learnlm|gemma/i';
    $known = array();
    foreach ($defaults[$p] as $m) {
        $known[$m['id']] = true;
    }
    $extra = array();
    foreach (array_unique($ids) as $id) {
        if (ai_valid_model($id) && !preg_match($skip, $id) && !isset($known[$id])) {
            $extra[] = $id;
        }
    }
    rsort($extra);
    $models = $defaults[$p];
    foreach (array_slice($extra, 0, 40) as $id) {
        $models[] = array('id' => $id, 'label' => $id);
    }
    json_out(200, array('ok' => true, 'models' => $models));
}

function ai_clean_messages($raw)
{
    $out = array();
    if (!is_array($raw)) {
        return $out;
    }
    foreach (array_slice($raw, -24) as $m) {
        $role = (is_array($m) && isset($m['role']) && ($m['role'] === 'assistant' || $m['role'] === 'user')) ? $m['role'] : null;
        $content = (is_array($m) && isset($m['content']) && is_string($m['content'])) ? trim($m['content']) : '';
        if (function_exists('mb_substr')) {
            $content = mb_substr($content, 0, 8000, 'UTF-8');
        }
        if ($role === null || $content === '') {
            continue;
        }
        $n = count($out);
        if ($n > 0 && $out[$n - 1]['role'] === $role) {
            $out[$n - 1]['content'] .= "\n\n" . $content; // providers want turns to alternate
        } else {
            $out[] = array('role' => $role, 'content' => $content);
        }
    }
    while ($out && $out[0]['role'] !== 'user') {
        array_shift($out);
    }
    return $out;
}

/* Some web servers (this NAS's included) hold back anything smaller than about 4 KB, which would
   make an answer appear all at once. So text goes out in small batches, each padded with spaces
   to push it through. The app ignores the padding. */
define('STREAM_PAD', 4200);
define('STREAM_EVERY', 0.12);

function ai_send_line($o)
{
    $line = json_encode($o, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $pad = STREAM_PAD - strlen($line);
    echo $line . ($pad > 0 ? str_repeat(' ', $pad) : '') . "\n";
    @ob_flush();
    @flush();
}

function ai_emit($o)
{
    static $text = '';
    static $last = 0.0;
    $isText = isset($o['t']) && count($o) === 1;
    if ($isText) {
        $text .= $o['t'];
        if (microtime(true) - $last < STREAM_EVERY) {
            return; // goes out with the next batch, or with the closing line
        }
    }
    if ($text !== '') {
        ai_send_line(array('t' => $text));
        $text = '';
        $last = microtime(true);
    }
    if (!$isText) {
        ai_send_line($o);
    }
}

/* A self-test: six lines, half a second apart. Shows whether this web server passes text on as it is written. */
function stream_test()
{
    @ini_set('zlib.output_compression', '0');
    @ini_set('implicit_flush', '1');
    while (ob_get_level() > 0) {
        @ob_end_flush();
    }
    header('Content-Type: application/x-ndjson; charset=utf-8');
    header('Cache-Control: no-cache, no-transform');
    header('X-Accel-Buffering: no');
    ai_emit(array('start' => true));
    for ($i = 1; $i <= 6; $i++) {
        usleep(500000);
        ai_emit(array('t' => 'line ' . $i . ' '));
    }
    ai_emit(array('done' => true, 'note' => null));
    exit;
}

function ai_handle_event($p, $block, &$st)
{
    $data = array();
    foreach (preg_split('/\r?\n/', $block) as $line) {
        if (strpos($line, 'data:') === 0) {
            $data[] = preg_replace('/^ /', '', substr($line, 5));
        }
    }
    $text = implode("\n", $data);
    if ($text === '' || $text === '[DONE]') {
        return;
    }
    $ev = json_decode($text, true);
    if (!is_array($ev)) {
        return;
    }
    if ($p === 'openai') {
        $type = isset($ev['type']) ? $ev['type'] : '';
        if ($type === 'response.output_text.delta' || $type === 'response.refusal.delta') {
            if (isset($ev['delta']) && is_string($ev['delta']) && $ev['delta'] !== '') {
                ai_emit(array('t' => $ev['delta']));
            }
        } elseif ($type === 'response.incomplete') {
            $reason = isset($ev['response']['incomplete_details']['reason']) ? $ev['response']['incomplete_details']['reason'] : '';
            $st['note'] = $reason === 'content_filter' ? 'The answer was stopped by OpenAI\'s content filter.' : 'The answer was cut short.';
        } elseif ($type === 'response.failed') {
            $err = (isset($ev['response']['error']) && is_array($ev['response']['error'])) ? $ev['response']['error'] : array();
            $st['failure'] = ai_provider_error('openai', 400, json_encode(array('error' => $err)));
        } elseif ($type === 'error') {
            $err = (isset($ev['error']) && is_array($ev['error'])) ? $ev['error'] : $ev;
            $st['failure'] = ai_provider_error('openai', 400, json_encode(array('error' => $err)));
        }
        return;
    }
    if (isset($ev['error']) && is_array($ev['error'])) {
        $st['failure'] = ai_provider_error('gemini', isset($ev['error']['code']) ? (int) $ev['error']['code'] : 400, json_encode(array('error' => $ev['error'])));
        return;
    }
    if (!empty($ev['promptFeedback']['blockReason'])) {
        $st['note'] = 'Gemini blocked that question. Try wording it differently.';
        return;
    }
    $c = isset($ev['candidates'][0]) && is_array($ev['candidates'][0]) ? $ev['candidates'][0] : array();
    $parts = (isset($c['content']['parts']) && is_array($c['content']['parts'])) ? $c['content']['parts'] : array();
    foreach ($parts as $part) {
        if (isset($part['text']) && is_string($part['text']) && $part['text'] !== '' && empty($part['thought'])) {
            ai_emit(array('t' => $part['text']));
        }
    }
    $finish = isset($c['finishReason']) ? $c['finishReason'] : '';
    if ($finish === 'MAX_TOKENS') {
        $st['note'] = 'The answer was cut short.';
    } elseif ($finish !== '' && $finish !== 'STOP' && $finish !== 'FINISH_REASON_UNSPECIFIED') {
        $st['note'] = 'Gemini stopped the answer early. Try wording the question differently.';
    }
}

/* Sends the question and passes the answer on as it arrives. Returns array('note' => ..) or array('error' => array(code, message)). */
function ai_stream($p, $key, $model, $depth, $system, $messages, $withThinking = true)
{
    if ($p === 'openai') {
        $url = ai_openai_base() . '/responses';
        $headers = array('Content-Type: application/json', 'Authorization: Bearer ' . $key);
        $body = array('model' => $model, 'instructions' => $system, 'stream' => true, 'store' => false, 'input' => $messages);
        if ($withThinking) {
            $body['reasoning'] = array('effort' => $depth === 'thorough' ? 'high' : 'low');
        }
    } else {
        $url = ai_gemini_base() . '/v1beta/models/' . rawurlencode($model) . ':streamGenerateContent?alt=sse';
        $headers = array('Content-Type: application/json', 'x-goog-api-key: ' . $key);
        $contents = array();
        foreach ($messages as $m) {
            $contents[] = array('role' => $m['role'] === 'assistant' ? 'model' : 'user', 'parts' => array(array('text' => $m['content'])));
        }
        $body = array('system_instruction' => array('parts' => array(array('text' => $system))), 'contents' => $contents);
        if ($withThinking) {
            $body['generationConfig'] = array('thinkingConfig' => array('thinkingLevel' => $depth === 'thorough' ? 'high' : 'low'));
        }
    }
    $payload = json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $st = array('status' => 0, 'buf' => '', 'err' => '', 'note' => null, 'failure' => null);
    $errno = 0;
    foreach (array('', __DIR__ . '/cacert.pem') as $ca) {
        if ($ca !== '' && !is_readable($ca)) {
            continue;
        }
        $c = http_prepare($url, 'POST', $headers, $payload, 180);
        if ($ca !== '') {
            curl_setopt($c, CURLOPT_CAINFO, $ca);
        }
        curl_setopt($c, CURLOPT_WRITEFUNCTION, function ($ch, $chunk) use (&$st, $p) {
            if ($st['status'] === 0) {
                $st['status'] = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            }
            if ($st['status'] !== 200) {
                if (strlen($st['err']) < 20000) {
                    $st['err'] .= $chunk;
                }
                return strlen($chunk);
            }
            $st['buf'] .= $chunk;
            while (preg_match('/\r?\n\r?\n/', $st['buf'], $m, PREG_OFFSET_CAPTURE)) {
                $block = substr($st['buf'], 0, $m[0][1]);
                $st['buf'] = substr($st['buf'], $m[0][1] + strlen($m[0][0]));
                ai_handle_event($p, $block, $st);
            }
            return connection_aborted() ? 0 : strlen($chunk); // the person pressed Stop
        });
        curl_exec($c);
        $errno = curl_errno($c);
        if ($st['status'] === 0) {
            $st['status'] = (int) curl_getinfo($c, CURLINFO_HTTP_CODE);
        }
        unset($c);
        if (!in_array($errno, array(35, 51, 58, 59, 60, 77, 83), true)) {
            break;
        }
    }
    if ($st['status'] === 200) {
        if (trim($st['buf']) !== '') {
            ai_handle_event($p, $st['buf'], $st);
        }
        if ($st['failure']) {
            return array('error' => $st['failure']);
        }
        if ($errno !== 0 && $errno !== 23) { // 23 = we stopped it ourselves
            return array('error' => ai_network_error($p, $errno));
        }
        return array('note' => $st['note']);
    }
    if ($st['status'] === 0) {
        return array('error' => ai_network_error($p, $errno));
    }
    // Models without a thinking setting reject it, so try once more without.
    if ($withThinking && $st['status'] === 400 && preg_match('/reasoning|thinking/i', $st['err'])) {
        return ai_stream($p, $key, $model, $depth, $system, $messages, false);
    }
    return array('error' => ai_provider_error($p, $st['status'], $st['err']));
}

/* Streams the answer as lines of JSON: {"t": text}, then {"done": true} or {"error": message}. */
function ai_chat()
{
    $names = ai_names();
    $b = body_json();
    $s = ai_load();
    $p = $s['provider'];
    $messages = ai_clean_messages(isset($b['messages']) ? $b['messages'] : null);
    $n = count($messages);
    if ($n === 0 || $messages[$n - 1]['role'] !== 'user') {
        fail(400, 'Type a question first.');
    }
    $system = (isset($b['system']) && is_string($b['system'])) ? trim($b['system']) : '';
    if ($system === '' || strlen($system) > 200000) {
        fail(400, 'The question arrived without its briefing. Reload the page and try again.');
    }
    if (!isset($s['keys'][$p])) {
        fail(400, 'Add your ' . $names[$p] . ' key in Settings first.', array('code' => 'no_key'));
    }
    if (!function_exists('curl_init')) {
        fail(500, 'PHP on this NAS has no curl support, which the assistant needs.');
    }
    @set_time_limit(300);
    @ini_set('zlib.output_compression', '0');
    @ini_set('implicit_flush', '1');
    while (ob_get_level() > 0) {
        @ob_end_flush();
    }
    header('Content-Type: application/x-ndjson; charset=utf-8');
    header('Cache-Control: no-cache, no-transform');
    header('X-Accel-Buffering: no');
    ai_emit(array('start' => true, 'provider' => $p, 'model' => $s['models'][$p]));
    $r = ai_stream($p, $s['keys'][$p]['k'], $s['models'][$p], $s['depth'], $system, $messages);
    if (isset($r['error'])) {
        ai_emit(array('error' => $r['error'][1], 'code' => $r['error'][0]));
    } else {
        ai_emit(array('done' => true, 'note' => $r['note']));
    }
    exit;
}

// ---------------------------------------------------------------- which request is this?

guard_request();
$route = isset($_GET['p']) ? trim((string) $_GET['p'], '/') : '';
$method = $_SERVER['REQUEST_METHOD'];

if ($route === 'state' && $method === 'GET') {
    state_get();
} elseif ($route === 'state' && $method === 'PUT') {
    state_put();
} elseif ($route === 'export/backup' && $method === 'GET') {
    export_backup();
} elseif ($route === 'fx' && $method === 'GET') {
    fx_get();
} elseif ($route === 'ai/settings' && $method === 'GET') {
    json_out(200, ai_public(ai_load()));
} elseif ($route === 'ai/settings' && $method === 'PUT') {
    ai_settings_put();
} elseif ($route === 'ai/models' && $method === 'GET') {
    ai_models_get();
} elseif ($route === 'ai/chat' && $method === 'POST') {
    ai_chat();
} elseif ($route === 'about/stream' && $method === 'GET') {
    stream_test();
} elseif ($route === 'about' && $method === 'GET') {
    json_out(200, array('app' => 'Tax Return Desk', 'version' => APP_VERSION, 'php' => PHP_VERSION, 'dataFolderReady' => data_ready(), 'curl' => function_exists('curl_init')));
}
fail(404, 'Unknown request.');
