# Dot-sourced by smoke.ps1 after deposit-scenarios.ps1. Real HTTP requests and the run's isolated database.
$historyOwner = Call $retail '/customers' 'POST' @{name='History Smoke Customer';phone='0900000085';address='85 History Street';cityCode='101';customerType='Individual';createPortalLogin=$true} 201
$historyClient = SignIn 'Customer' $historyOwner.portalUsername $historyOwner.temporaryPassword
$historyRequest = Call $retail '/requests' 'POST' @{customerId=$historyOwner.id;planId=$bb.id;connectionCount=1;hasNexusLandline=$false} 201
$historyOrder = Call $retail "/requests/$($historyRequest.id)/confirm" 'POST' $null 201
$null = Advance-ToSurveyApproved $historyOrder.code
$historyConnection = Complete-FromFinalBilling $historyOrder.code
$historyAccount = $historyConnection.accountId
$historyRoute = "/billing/accounts/$historyAccount"

# Period 1: Reject partial payments across all 3 channels; Retail settles full $252.54
$historyFirstBill = Call $billing $historyRoute 'POST'
$null = Call $retail "/retail/billing/accounts/$historyAccount/payment" 'POST' @{amount=40;note='Partial retail blocked'} 400
$null = Call $billing "$historyRoute/payment" 'POST' @{amount=60;note='Partial office blocked'} 400
$null = Call $historyClient "/customer/billing/$historyAccount/payments" 'POST' @{invoiceId=$historyFirstBill.invoiceId;amount=10;note='Partial PayPal blocked'} 400
$historyAfterRetail = Call $retail "/retail/billing/accounts/$historyAccount/payment" 'POST' @{amount=252.54;note='H-RETAIL-001 full outlet receipt'}
Check ($historyAfterRetail.status -eq 'Paid' -and $historyAfterRetail.payments.Count -eq 1 -and $historyAfterRetail.paidAmount -eq 252.54 -and $historyAfterRetail.dueAmount -eq 0) 'history H01 partial payments rejected across all channels and retail full payment persisted'
$historyIds = @($historyAfterRetail.payments.id | Sort-Object)

# Period 2 (unpaid) rolls over into Period 3 ($505.08 total) while retaining Period 1 history
$historySecondStart = ([DateTimeOffset]::Parse($historyFirstBill.billingPeriodEnd)).UtcDateTime
$historySecondBill = Call $billing $historyRoute 'POST' @{periodStart=$historySecondStart.ToString('o');periodEnd=$historySecondStart.AddMonths(1).ToString('o')}
$historyThirdStart = ([DateTimeOffset]::Parse($historySecondBill.billingPeriodEnd)).UtcDateTime
$historyRolled = Call $billing $historyRoute 'POST' @{periodStart=$historyThirdStart.ToString('o');periodEnd=$historyThirdStart.AddMonths(1).ToString('o')}
Check ($historyRolled.paidAmount -eq 0 -and $historyRolled.previousDueBalance -eq 252.54 -and $historyRolled.totalAmount -eq 505.08 -and
    $historyRolled.payments.Count -eq 1 -and (@($historyRolled.payments.id | Sort-Object) -join ',') -eq ($historyIds -join ',')) 'history H02 rollover carries unpaid balance cleanly and retains prior payment IDs'

$historyRetail = Call $retail "/retail/billing/accounts/$historyAccount"
$historyList = @(Call $billing "/billing/accounts?q=$historyAccount")[0]
$historyOwned = @(Call $historyClient '/customer/billing' | Where-Object accountId -eq $historyAccount)[0]
Check ($historyRetail.payments.Count -eq 1 -and $historyList.payments.Count -eq 1 -and $historyOwned.payments.Count -eq 1) 'history H03 retail, billing list/detail and customer see the same all-period history'
$retailHistoryReceipt = @($historyRetail.payments | Where-Object channel -eq 'RetailOutlet')[0]
Check ($retailHistoryReceipt.retailShopId -gt 0 -and $retailHistoryReceipt.retailShopName -and
    $retailHistoryReceipt.paidByUsername -eq 'retail.demo' -and $retailHistoryReceipt.paidByDisplayName -and
    $retailHistoryReceipt.receiptCode -match '^PAY-\d{10,}$' -and $retailHistoryReceipt.invoiceNumber -eq $historyFirstBill.invoiceNumber) 'history H04 persisted outlet, actual collector, invoice and internal payment code'

# Reject overpayment on Period 3, then Billing settles Period 3 in full ($505.08)
$null = Call $billing "$historyRoute/payment" 'POST' @{amount=506;note='Should not silently truncate'} 409
$historyCurrent = Call $billing "$historyRoute/payment" 'POST' @{amount=505.08;note='H-OFFICE-001 full office settlement'}
Check ($historyCurrent.status -eq 'Paid' -and $historyCurrent.payments.Count -eq 2 -and ($historyCurrent.payments | Measure-Object amount -Sum).Sum -eq 757.62 -and
    $historyCurrent.paidAmount -eq 505.08 -and $historyCurrent.dueAmount -eq 0) 'history H05 rejected overpayment adds nothing; office full settlement persists cleanly'

# Period 4 settled via PayPal full checkout -> all 3 live channels persisted
$historyFourthStart = ([DateTimeOffset]::Parse($historyRolled.billingPeriodEnd)).UtcDateTime
$historyFourth = Call $billing $historyRoute 'POST' @{periodStart=$historyFourthStart.ToString('o');periodEnd=$historyFourthStart.AddMonths(1).ToString('o')}
$historyPayPal = Call $historyClient "/customer/billing/$historyAccount/payments" 'POST' @{invoiceId=$historyFourth.invoiceId;reference='PP-HIST0001';note='H-PAYPAL-001 full balance'} 201
$historyPayPalReceipt = @($historyPayPal.payments | Where-Object channel -eq 'CustomerPortal')[0]
Check ($historyPayPal.status -eq 'Paid' -and $historyPayPal.dueAmount -eq 0 -and $historyPayPal.payments.Count -eq 3 -and
    @($historyPayPal.payments.channel | Select-Object -Unique).Count -eq 3 -and
    $historyPayPalReceipt.method -eq 'PayPal' -and $historyPayPalReceipt.reference -eq 'PP-HIST0001' -and
    $historyPayPalReceipt.amount -eq 252.54) 'history H05b PayPal full-balance checkout settles across all 3 live channels with PP- reference'

$historyFifthStart = ([DateTimeOffset]::Parse($historyFourth.billingPeriodEnd)).UtcDateTime
$historyFifth = Call $billing $historyRoute 'POST' @{periodStart=$historyFifthStart.ToString('o');periodEnd=$historyFifthStart.AddMonths(1).ToString('o')}
Check ($historyFifth.payments.Count -eq 3 -and $historyFifth.paidAmount -eq 0 -and $historyFifth.totalAmount -eq 252.54 -and
    ($historyFifth.payments | Measure-Object amount -Sum).Sum -eq 1010.16) 'history H06 subsequent period retains all 3 receipts across 3 channels with zero carried debt'
Check (@(Call $regClient '/customer/billing' | Where-Object accountId -eq $historyAccount).Count -eq 0) 'history H07 another customer cannot see this history'
$null = Call $historyClient $historyRoute 'GET' $null 403
$null = Call $techLead "/technical/connections/$historyAccount/terminate" 'POST' @{note='Close payment-history scenario'}
$null = Call $billing "/deposits/$($historyOrder.code)/refunds" 'POST' (New-DepositMoney 500 'Deposit refund is not a service payment')
$historyAfterRefund = Call $billing $historyRoute
Check ($historyAfterRefund.payments.Count -eq 3 -and $historyAfterRefund.dueAmount -eq 252.54 -and
    ($historyAfterRefund.payments | Measure-Object amount -Sum).Sum -eq 1010.16) 'history H08 deposit refunds stay in separate ledger without altering billing payment history'
