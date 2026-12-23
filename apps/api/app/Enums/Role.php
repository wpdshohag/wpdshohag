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
                fn (Permission $p) => $p !== Permission::ManageShop,
            )),
            self::Cashier => [Permission::Sell, Permission::CollectDue, Permission::ManageCustomers],
            self::InventoryManager => [
                Permission::ManageProducts, Permission::ViewCost, Permission::AdjustStock, Permission::ManagePurchases,
            ],
            self::Accountant => [
                Permission::CollectDue, Permission::ViewCost, Permission::ManagePurchases,
                Permission::PaySuppliers, Permission::ManageExpenses, Permission::ManageCash, Permission::ViewReports,
            ],
        };
    }

    public function can(Permission $permission): bool
    {
        return in_array($permission, $this->permissions(), true);
    }
}
