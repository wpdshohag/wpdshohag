<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Http\Controllers\Controller;
use App\Models\Expense;
use App\Services\MoneyService;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ExpenseController extends Controller
{
    private const CATEGORIES = ['rent', 'electricity', 'salary', 'transport', 'food', 'repair', 'delivery', 'other'];

    public function __construct(private MoneyService $money) {}

    public function index(Request $request, TenantContext $context)
    {
        $filters = $request->validate(['category' => ['nullable', Rule::in(self::CATEGORIES)]]);
        $page = Expense::with('user:id,name')->where('branch_id', $context->branch()->id)->when($filters['category'] ?? null, fn ($q, $c) => $q->where('category', $c))
            ->latest('occurred_at')->orderByDesc('id')->paginate(30);

        return $this->page($page, $this->present(...));
    }

    public function store(Request $request)
    {
        $expense = $this->money->expense($request->validate([
            'client_id' => ['required', 'uuid'],
            'category' => ['required', Rule::in(self::CATEGORIES)],
            'amount' => ['required', ...self::MONEY, 'gt:0'],
            'method' => ['required', Rule::enum(PaymentMethod::class)],
            'note' => ['nullable', 'string', 'max:255'],
        ]));

        return $this->data($this->present($expense->load('user')), $expense->wasRecentlyCreated ? 201 : 200);
    }

    public function reverse(Request $request, Expense $expense)
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);

        return $this->data($this->present($this->money->reverseExpense($expense, $data['reason'])->load('user')));
    }

    private function present(Expense $expense): array
    {
        return $expense->only('id', 'number', 'category', 'amount', 'method', 'note', 'status', 'occurred_at') + ['user' => $expense->user->name];
    }
}
