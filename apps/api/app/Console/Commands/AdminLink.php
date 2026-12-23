<?php

namespace App\Console\Commands;

use App\Services\AdminSetup;
use Illuminate\Console\Command;

class AdminLink extends Command
{
    protected $signature = 'dokanos:admin-link {file : Where to write the link. Keep it outside the site}';

    protected $description = 'Writes a one-time link that makes the first account of the platform panel. Does nothing once there is one';

    public function handle(AdminSetup $setup): int
    {
        $file = $this->argument('file');
        $code = $setup->issue();
        if ($code === null) {
            if (is_file($file)) {
                unlink($file);
            }
            $this->info('The panel already has an account.');

            return self::SUCCESS;
        }
        // Closed to other users of the host before the code goes in. The code follows a #, so it never reaches a server log.
        touch($file);
        chmod($file, 0600);
        file_put_contents($file, url('/admin/setup').'#'.$code."\n");
        $this->info("A link for the first panel account is in {$file}. It works once, for three days.");

        return self::SUCCESS;
    }
}
