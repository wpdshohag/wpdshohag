<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Services\Audit;
use App\Services\ReportService;
use App\Services\ShopBackup;
use App\Services\ShopBooks;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

/** The owner's way to take the whole shop home, bring it back, or start again. */
class ShopBooksController extends Controller
{
    private const MOST_KILOBYTES = 64 * 1024;

    public function __construct(private ShopBooks $books) {}

    public function index()
    {
        return $this->data($this->books->list());
    }

    public function backup(ShopBackup $backup, ReportService $reports, Audit $audit)
    {
        set_time_limit(300);
        $path = tempnam(sys_get_temp_dir(), 'dokanos-backup-');
        try {
            // Written while the shop is still selected: row security ends with the request.
            $backup->write($path);
            $audit->record('data.backed_up');
        } catch (\Throwable $problem) {
            @unlink($path);
            throw $problem;
        }

        return response()->download($path, "khatapati-backup-{$reports->today()}.json.gz", ['Content-Type' => 'application/gzip'])->deleteFileAfterSend();
    }

    public function reset(Request $request)
    {
        $this->assertPassword($request);

        return $this->opened($this->books->startAgain());
    }

    public function restore(Request $request, ShopBackup $backup)
    {
        $file = $request->file('file');
        // PHP drops a file above the server's own limit and only leaves the reason.
        if ($file && ! $file->isValid()) {
            throw new DomainRuleException('backup_too_large', 'The file did not arrive whole. It may be too large.', 413);
        }
        $request->validate(['file' => ['required', 'file', 'max:'.self::MOST_KILOBYTES]]);
        $this->assertPassword($request);
        set_time_limit(300);

        return $this->opened($backup->restore($file->getRealPath()));
    }

    public function open(Request $request, string $books)
    {
        $this->books->closed()->findOrFail($books);
        $this->assertPassword($request);

        return $this->opened($this->books->reopen($books));
    }

    /** An unlocked phone on the counter is not enough to change the books. */
    private function assertPassword(Request $request): void
    {
        $data = $request->validate(['password' => ['required', 'string']]);
        $request->user()->mustHavePassword();
        if (! Hash::check($data['password'], $request->user()->password)) {
            throw new DomainRuleException('password_wrong', 'The current password is wrong.');
        }
    }

    private function opened(Tenant $books)
    {
        return $this->data($books->only('id', 'name'));
    }
}
