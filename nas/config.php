<?php
// =====================================================================
//  TAX RETURN DESK ON THE NAS - SETTINGS
//  Almost everything is set inside the app. These lines are the only
//  things kept in a file. Keep the semicolon at the end of each line.
// =====================================================================

// true = only devices on your home network can open the app or reach its data.
// Leave this on: the app holds your tax figures and, if you add one, your AI key.
$HOME_NETWORK_ONLY = true;

// The app answers when it is opened by the NAS's address (like 192.168.1.50) or a
// home-style name (like nas.local). If you open it by another name, list it here,
// for example: array('mynas.example.com');
$EXTRA_HOSTS = array();

// How many daily safety copies of your figures to keep in the data folder.
$KEEP_DAILY_COPIES = 30;
