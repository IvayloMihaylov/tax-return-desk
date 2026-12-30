TAX RETURN DESK ON YOUR NAS
===========================

Open it:   http://<your NAS address>/taxdesk/     (any device on your home network)

What is in this folder
----------------------
index.html, assets/, fonts/, forms/   The app's pages, fonts and the blank HMRC forms.
api.php                               Saves your figures and fetches exchange rates and AI answers.
config.php                            Three settings you can change by hand. The rest is set in the app.
data/                                 YOUR DATA. Everything you enter and set up lives here:
    return.php                          your figures and trades (both tax years)
    assistant.php                       AI assistant settings and your API key, if you add one
    return-copy-YYYY-MM-DD.php          a safety copy from each day you changed something (last 30 kept)
_source/                              The full source code, so the app can be rebuilt or changed later.

Backing up
----------
Copy this whole folder. That is a complete backup, settings included.
To move to another NAS or web server with PHP 7.4 or newer, copy the folder there. Nothing else to install.
Inside the app, Return boxes > Backup file also saves your figures as one file.

Restoring a safety copy
-----------------------
In data/, copy the dated file you want over return.php (keep the first line of the file as it is).

Good to know
------------
- The app has no password. Anyone on your home network who knows the address can open it.
- It only answers on your home network. That is set in config.php.
- Files in data/ cannot be opened in a browser. They are plain text if you open them from the shared folder.
- Internet is only used for daily exchange rates (trade import) and the AI assistant, if you switch it on.
- Updating the app: replace everything except data/ and config.php.
