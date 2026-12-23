<?php

namespace App\Enums;

enum Permission: string
{
    case Sell = 'sell';
    case ViewAllSales = 'view_all_sales';
    case DiscountFreely = 'discount_freely';
    case ReverseSale = 'reverse_sale';
    case CollectDue = 'collect_due';
    case ExceedCreditLimit = 'exceed_credit_limit';
    case ManageCustomers = 'manage_customers';
    case ManageProducts = 'manage_products';
    case ViewCost = 'view_cost';
    case AdjustStock = 'adjust_stock';
    case ManagePurchases = 'manage_purchases';
    case PaySuppliers = 'pay_suppliers';
    case ManageExpenses = 'manage_expenses';
    case ManageCash = 'manage_cash';
    case ViewReports = 'view_reports';
    case ManagePayroll = 'manage_payroll';
    case MarkAttendance = 'mark_attendance';
    case ManageShop = 'manage_shop';
}
