<?php

namespace App\Enums;

enum Role: string
{
    case Owner = 'owner';
    case Manager = 'manager';
    case Cashier = 'cashier';
    case InventoryManager = 'inventory_manager';
    case Accountant = 'accountant';

    /** @return list<Permission> */
    public function permissions(): array
    {
        return match ($this) {
            self::Owner => Permission::cases(),
            self::Manager => array_values(array_filter(
                Permission::cases(),
                // Colleagues' wages are for the owner to show. The owner can allow it person by person.
                fn (Permission $p) => ! in_array($p, [Permission::ManageShop, Permission::ManagePayroll], true),
            )),
            self::Cashier => [Permission::Sell, Permission::CollectDue, Permission::ManageCustomers],
            self::InventoryManager => [
                Permission::ManageProducts, Permission::ViewCost, Permission::AdjustStock, Permission::ManagePurchases,
            ],
            self::Accountant => [
                Permission::CollectDue, Permission::ViewCost, Permission::ManagePurchases,
                Permission::PaySuppliers, Permission::ManageExpenses, Permission::ManageCash, Permission::ViewReports,
                Permission::ManagePayroll, Permission::MarkAttendance,
            ],
        };
    }

    public function can(Permission $permission): bool
    {
        return in_array($permission, $this->permissions(), true);
    }
}
