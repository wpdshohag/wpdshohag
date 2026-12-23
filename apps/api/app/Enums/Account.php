<?php

namespace App\Enums;

/** The fixed chart of accounts. Shopkeepers never see these names. */
enum Account: string
{
    case Cash = 'cash';
    case Bkash = 'bkash';
    case Nagad = 'nagad';
    case Bank = 'bank';
    case Receivable = 'receivable';
    case Inventory = 'inventory';
    case Payable = 'payable';
    case OpeningEquity = 'opening_equity';
    case Sales = 'sales';
    case SalesDiscount = 'sales_discount';
    case CostOfGoods = 'cogs';
    case SalesReturn = 'sales_return';
    case Expense = 'expense';
    case StockLoss = 'stock_loss';
    case CashDifference = 'cash_difference';
    case OwnerEquity = 'owner_equity';
    /** VAT taken from customers and not yet paid to the government. */
    case Vat = 'vat';
    /** Goods and cash on the way from one branch to another. Zero after every transfer. */
    case Transit = 'transit';
    /** Money couriers took from customers and have not handed over. */
    case Courier = 'courier';
    /** Wages earned and not yet paid. An advance makes it negative. */
    case Wages = 'wages';
}
