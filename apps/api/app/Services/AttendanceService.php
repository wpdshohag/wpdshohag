<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Attendance;
use App\Models\Worker;
use App\Support\Decimal;
use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final class AttendanceService
{
    public function __construct(private PayrollService $payroll, private ReportService $reports, private Audit $audit) {}

    /** @param list<array{worker_id: string, status: ?string}> $marks */
    public function mark(string $day, array $marks): void
    {
        if ($day > $this->reports->today()) {
            throw new DomainRuleException('day_not_started', 'This day has not started yet.', 422);
        }
        DB::transaction(function () use ($day, $marks) {
            // Locked in one order, so two people marking the same day wait for each other.
            $workers = $this->payroll->workers()->whereIn('id', array_column($marks, 'worker_id'))->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $before = Attendance::where('day', $day)->whereIn('worker_id', $workers->keys())->get()->keyBy('worker_id');
            foreach ($marks as ['worker_id' => $id, 'status' => $status]) {
                $worker = $workers[$id] ?? throw new DomainRuleException('worker_not_found', 'This person was not found.', 404);
                $old = $before[$id] ?? null;
                if ($old?->status === $status) {
                    continue;
                }
                if ($old) {
                    $this->audit->record('attendance.changed', $worker, ['name' => $worker->name, 'day' => $day, 'from' => $old->status, 'to' => $status]);
                }
                if ($status === null) {
                    $old->delete();
                } else {
                    ($old ?? new Attendance(['worker_id' => $id, 'day' => $day]))->fill(['status' => $status, 'user_id' => auth()->id()])->save();
                }
            }
        });
    }

    /**
     * Every mark of one month, per person.
     *
     * @param  Collection<int, string>  $workerIds
     * @return Collection<string, array{days: object, present: int, half: int, leave: int, absent: int}>
     */
    public function month(string $month, Collection $workerIds): Collection
    {
        $first = CarbonImmutable::parse("{$month}-01");
        $marks = Attendance::whereIn('worker_id', $workerIds)->whereBetween('day', [$first->toDateString(), $first->endOfMonth()->toDateString()])->orderBy('day')->get()->groupBy('worker_id');

        return $workerIds->mapWithKeys(function (string $id) use ($marks) {
            $mine = $marks->get($id, collect());

            return [$id => ['days' => (object) $mine->mapWithKeys(fn (Attendance $m) => [$m->day->toDateString() => $m->status])->all()]
                + array_replace(array_fill_keys(Attendance::STATUSES, 0), $mine->countBy('status')->all())];
        });
    }

    /** What the missed days are worth in whole taka. It is a suggestion: the owner decides what is cut. */
    public function cut(Worker $worker, string $month, array $counts): BigDecimal
    {
        $halves = $counts['absent'] * 2 + $counts['half'];

        return Decimal::of($worker->monthly_salary)->multipliedBy($halves)
            ->dividedBy(CarbonImmutable::parse("{$month}-01")->daysInMonth * 2, 0, RoundingMode::Down)->toScale(2);
    }
}
