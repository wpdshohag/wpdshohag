<?php

use Illuminate\Support\Facades\Schedule;

// Needs one cron line on the server: * * * * * php artisan schedule:run
Schedule::command('dokanos:daily')->dailyAt('09:00')->timezone('Asia/Dhaka')->withoutOverlapping();
