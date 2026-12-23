<?php

use App\Models\User;
use Illuminate\Support\Facades\Hash;

function hire(Shop $shop, array $data = [])
{
    return $shop->post('employees', $data + ['name' => 'Ali', 'phone' => '01911111111', 'role' => 'cashier', 'password' => 'first-pass']);
}

test('TEAM-1: a new employee signs in, must choose a password, and then works with their role', function () {
    $shop = shop();
    hire($shop)->assertCreated()->assertJson(['data' => ['is_invited' => false, 'can_reset_password' => true]]);
    hire($shop)->assertStatus(409)->assertJsonPath('code', 'employee_exists');

    $ali = User::where('phone', '01911111111')->first();
    $as = new Shop($shop->id, $ali);
    $this->withHeader('Referer', 'http://localhost:8000')->postJson('/api/v1/auth/login', ['phone' => '01911111111', 'password' => 'first-pass'])->assertOk()->assertJsonPath('data.must_change_password', true);
    $as->get('products')->assertForbidden()->assertJsonPath('code', 'password_change_required');
    $as->post('auth/change-password', ['current' => 'nope', 'password' => 'my-own-pass'])->assertJsonPath('code', 'password_wrong');
    $as->post('auth/change-password', ['current' => 'first-pass', 'password' => 'my-own-pass'])->assertOk()->assertJsonPath('data.must_change_password', false);
    $as->get('products')->assertOk();
    $as->get('employees')->assertForbidden();
});

test('TEAM-3: the owner can narrow or widen what one person may do, but never hand over the shop', function () {
    $shop = shop();
    $member = hire($shop)->json('data');
    $ali = new Shop($shop->id, tap(User::where('phone', '01911111111')->first())->update(['must_change_password' => false]));
    $ali->get('reports/employees?from=2030-01-01&to=2030-01-02')->assertForbidden();
    $shop->call('PATCH', "employees/{$member['id']}", ['permissions' => ['sell', 'view_reports']])->assertOk()->assertJsonPath('data.is_custom', true);
    $ali->get('reports/employees?from=2030-01-01&to=2030-01-02')->assertOk();
    $shop->call('PATCH', "employees/{$member['id']}", ['permissions' => ['manage_shop']])->assertUnprocessable();
    $shop->call('PATCH', "employees/{$member['id']}", ['role' => 'owner'])->assertUnprocessable();
    $shop->call('PATCH', "employees/{$member['id']}", ['permissions' => null])->assertOk()->assertJsonPath('data.is_custom', false);

    $owner = collect($shop->get('employees')->json('data'))->firstWhere('role', 'owner');
    $shop->call('PATCH', "employees/{$owner['id']}", ['is_active' => false])->assertForbidden();
    $shop->call('PATCH', "employees/{$member['id']}", ['is_active' => false])->assertOk();
    $ali->get('products')->assertForbidden();
    expect(array_column($shop->get('activity')->assertOk()->json('data'), 'action'))->toContain('employee.added', 'employee.updated');
});

test('TEAM-4: someone who already has an account must agree, and their password stays theirs', function () {
    $shop = shop();
    $rina = User::create(['name' => 'Rina', 'phone' => '01922222222', 'password' => 'rina-pass', 'phone_verified_at' => now()])->fresh();
    $member = hire($shop, ['phone' => '01922222222'])->assertCreated()->assertJsonPath('data.is_invited', true)->json('data');
    $as = new Shop($shop->id, $rina);
    $as->get('products')->assertForbidden();
    $shop->post("employees/{$member['id']}/password", ['password' => 'stolen-pass'])->assertForbidden()->assertJsonPath('code', 'not_managed');
    expect(Hash::check('rina-pass', $rina->fresh()->password))->toBeTrue()->and($rina->fresh()->name)->toBe('Rina');

    $as->get('auth/me')->assertJsonPath('data.invitations.0.shop_id', $shop->id)->assertJsonPath('data.shops', []);
    $as->post('auth/invitations', ['shop_id' => $shop->id, 'accept' => true])->assertOk()->assertJsonPath('data.shops.0.id', $shop->id);
    $as->get('products')->assertOk();
    $as->post('auth/invitations', ['shop_id' => $shop->id, 'accept' => true])->assertNotFound();
});

test('TEAM-5: a shop resets the password only of an account it made, until that person has their own shop', function () {
    $shop = shop();
    $member = hire($shop)->json('data');
    $shop->post("employees/{$member['id']}/password", ['password' => 'second-pass'])->assertOk();
    $ali = User::where('phone', '01911111111')->first();
    expect(Hash::check('second-pass', $ali->password))->toBeTrue()->and($ali->must_change_password)->toBeTrue();
    shop([], $ali);
    $shop->post("employees/{$member['id']}/password", ['password' => 'third-pass-1'])->assertForbidden();
});

test('TEAM-6: sales by employee', function () {
    $shop = shop();
    $rice = $shop->product();
    $cashier = $shop->as('cashier');
    $cashier->sell($rice, '2', ['payments' => [['method' => 'cash', 'amount' => '204']]])->assertCreated();
    $today = now('Asia/Dhaka')->toDateString();
    $shop->get("reports/employees?from={$today}&to={$today}")->assertOk()->assertJson(['data' => [['name' => 'Cashier', 'sales' => 1, 'total' => '204.00', 'returned' => '0']]]);
});
