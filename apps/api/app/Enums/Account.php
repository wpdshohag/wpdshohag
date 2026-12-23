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
    case Expense = 'expense';
    case StockLoss = 'stock_loss';
}
