<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\Worker;
use App\Services\AttendanceService;
use App\Services\PayrollService;
use App\Services\ReportService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Who came to work. It shows names only, so a manager can keep it without seeing anyone's wages. */
class AttendanceController extends Controller
{
    public function __construct(private PayrollService $payroll, private AttendanceService $attendance, private ReportService $reports) {}

    public function day(Request $request)
    {
        $today = $this->reports->today();
        $day = $request->validate(['date' => ['nullable', 'date_format:Y-m-d']])['date'] ?? $today;

        return $this->answer($day, $today);
    }

    public function mark(Request $request)
    {
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d'],
            'marks' => ['required', 'array', 'min:1', 'max:200'],
            'marks.*.worker_id' => ['required', 'uuid', 'distinct'],
            'marks.*.status' => ['present', 'nullable', Rule::in(Attendance::STATUSES)],
        ]);
        $this->attendance->mark($data['date'], $data['marks']);

        return $this->answer($data['date'], $this->reports->today());
    }

    public function month(Request $request)
    {
        $this_month = substr($this->reports->today(), 0, 7);
        $month = $request->validate(['month' => ['nullable', 'date_format:Y-m']])['month'] ?? $this_month;
        $workers = $this->payroll->workers()->orderByDesc('is_active')->orderBy('name')->get();
        $marks = $this->attendance->month($month, $workers->pluck('id'));

        return response()->json([
            'data' => $workers->filter(fn (Worker $w) => $w->is_active || (array) $marks[$w->id]['days'])
                ->map(fn (Worker $w) => $w->only('id', 'name', 'job') + $marks[$w->id])->values(),
            'meta' => compact('month', 'this_month'),
        ]);
    }

    private function answer(string $day, string $today)
    {
        $marks = Attendance::where('day', $day)->pluck('status', 'worker_id');
        $workers = $this->payroll->workers()->orderBy('name')->get()->filter(fn (Worker $w) => $w->is_active || isset($marks[$w->id]));

        return response()->json([
            'data' => $workers->map(fn (Worker $w) => $w->only('id', 'name', 'job') + ['status' => $marks[$w->id] ?? null])->values(),
            'meta' => ['date' => $day, 'today' => $today],
        ]);
    }
}
