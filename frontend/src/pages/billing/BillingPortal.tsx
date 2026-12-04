import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { RoutePath, useRouter } from '../../router/router';
import { getBillingAccounts } from '../../services/billingApi';
import { getCities } from '../../services/catalogApi';
import { getBillingSurcharges } from '../../services/workflowApi';
import { apiRequest } from '../../services/apiClient';
import type { BillingView, DepositView, OrderWorkflowView } from '../../types/nexus';
import { ActionIconButton } from '../../components/ActionIconButton';
import { CopyableId, formatUsd, OrderStatusPill, StatusLabel } from '../../components/StatusViews';
import { WorkflowReportsDialog } from '../../components/WorkflowReportsDialog';
import { BillingRegistrySection } from './BillingRegistrySection';
import { BillingSurchargesSection } from './BillingSurchargesSection';
import { DepositsSection, needsDepositAction } from '../shared/DepositsSection';
import { AdvancesSection } from '../shared/AdvancesSection';
import { BILLING_SECTION_META, type BillingSection } from './billingTypes';

export function BillingPortal({
  section = 'accounts',
}: {
  section?: BillingSection;
}): JSX.Element {
  const { navigate } = useRouter();
  const [prevSection, setPrevSection] = useState<BillingSection>(section);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [creditRefresh, setCreditRefresh] = useState(0);
  const [itemCount, setItemCount] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [records, setRecords] = useState<BillingView[]>([]);
  const [depositRecords, setDepositRecords] = useState<DepositView[]>([]);
  const [surchargeRecords, setSurchargeRecords] = useState<OrderWorkflowView[]>([]);
  const [reportOrderCode, setReportOrderCode] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [citiesByCode, setCitiesByCode] = useState<Record<string, string>>({});

  const activeSectionRef = useRef<BillingSection>(section);
  const isMountedRef = useRef(true);

  if (prevSection !== section) {
    setPrevSection(section);
    setItemCount(null);
    setIsRefreshing(false);
  }

  useLayoutEffect(() => {
    activeSectionRef.current = section;
  }, [section]);

  useEffect(() => {
    isMountedRef.current = true;
    let cancelled = false;

    void Promise.resolve()
      .then(() => getCities())
      .then((cities) => {
        if (cancelled || !isMountedRef.current) return;
        const nextMap: Record<string, string> = {};
        for (const city of cities) {
          nextMap[city.code] = city.name;
        }
        setCitiesByCode(nextMap);
      })
      .catch(() => {
        // Non-fatal: fallback displays City {code}
      });

    return () => {
      cancelled = true;
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve()
      .then(() => getBillingAccounts())
      .then((data) => {
        if (!cancelled && isMountedRef.current) {
          setRecords(data);
        }
      })
      .catch(() => {});

    void Promise.resolve()
      .then(() => apiRequest<DepositView[]>('/deposits'))
      .then((data) => {
        if (!cancelled && isMountedRef.current) {
          setDepositRecords(data);
        }
      })
      .catch(() => {});

    void Promise.resolve()
      .then(() => getBillingSurcharges())
      .then((data) => {
        if (!cancelled && isMountedRef.current) {
          setSurchargeRecords(data);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [refreshTrigger]);

  const unpaidSurcharges = useMemo(
    () => surchargeRecords.filter((s) => !s.surchargePaid),
    [surchargeRecords],
  );
  const paidSurcharges = useMemo(
    () => surchargeRecords.filter((s) => s.surchargePaid),
    [surchargeRecords],
  );

  type SurchargeHistoryRow = OrderWorkflowView & Record<string, unknown>;
  const surchargeHistoryColumns: TableColumn<SurchargeHistoryRow>[] = [
    {
      key: 'code',
      header: 'Order ID',
      width: pixel(170),
      renderCell: (row) => <CopyableId value={row.code} label="Order ID" />,
    },
    {
      key: 'accountId',
      header: 'Account ID',
      width: pixel(210),
      renderCell: (row) =>
        row.accountId ? (
          <CopyableId value={row.accountId} label="Account ID" />
        ) : (
          <Token size="sm" color="orange" label="Awaiting Tech-Lead Activation" />
        ),
    },
    {
      key: 'customerName',
      header: 'Customer & Plan',
      width: proportional(1.4),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.customerName}</Text>
          <Text type="supporting">{row.planName}</Text>
        </VStack>
      ),
    },
    {
      key: 'surchargeTotalAmount',
      header: 'Collected Surcharge',
      width: proportional(1.2),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold" hasTabularNumbers>{formatUsd(row.surchargeTotalAmount)}</Text>
          <Text type="supporting" hasTabularNumbers>
            {formatUsd(row.surchargeSubtotal)} + Tax {formatUsd(row.surchargeTaxAmount)}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'method',
      header: 'Method & Ref',
      width: proportional(1.1),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.surchargePaymentMethod || 'Cash'}</Text>
          <Text type="supporting">{row.surchargePaymentReference || '—'}</Text>
        </VStack>
      ),
    },
    {
      key: 'paidAt',
      header: 'Paid At (UTC)',
      width: pixel(190),
      renderCell: (row) =>
        row.surchargePaidAt ? (
          <Timestamp value={row.surchargePaidAt} format="date_time" timezoneID="UTC" isTimezoneShown />
        ) : (
          <Text type="supporting">—</Text>
        ),
    },
    {
      key: 'status',
      header: 'Order Status',
      width: pixel(155),
      renderCell: (row) => <OrderStatusPill status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(76),
      align: 'end',
      renderCell: (row) => (
        <ActionIconButton
          action="reports"
          variant="secondary"
          label="View & Print Reports"
          onClick={() => setReportOrderCode(row.code)}
        />
      ),
    },
  ];

  const pendingDeposits = useMemo(
    () => depositRecords.filter((r) => needsDepositAction(r, 'Billing')),
    [depositRecords],
  );
  const depositSummaryText = useMemo(() => {
    const collectCount = pendingDeposits.filter(
      (r) => !r.needsReconciliation && r.orderStatus === 'Feasible' && !r.accountId && r.remainingToCollect > 0,
    ).length;
    const refundCount = pendingDeposits.filter((r) => r.refundableAmount > 0).length;
    const reconcileCount = pendingDeposits.filter((r) => r.needsReconciliation).length;
    const parts: string[] = [];
    if (collectCount > 0) parts.push(`${collectCount} awaiting collection`);
    if (refundCount > 0) parts.push(`${refundCount} awaiting refund`);
    if (reconcileCount > 0) parts.push(`${reconcileCount} need reconciliation`);
    return parts.join(' · ');
  }, [pendingDeposits]);

  const handleRecordUpsert = useCallback((record: BillingView) => {
    setCreditRefresh(prev => prev + 1);
    setRecords((prev) => {
      const index = prev.findIndex((item) => item.accountId === record.accountId);
      if (index >= 0) {
        const next = [...prev];
        next[index] = record;
        return next;
      }
      return [record, ...prev];
    });
  }, []);

  const handleBatchRefresh = useCallback((updatedRecords: BillingView[]) => {
    setRecords((prev) => {
      const map = new Map<string, BillingView>();
      for (const item of updatedRecords) {
        map.set(item.accountId, item);
      }
      return prev.map((item) => map.get(item.accountId) ?? item);
    });
  }, []);

  const sectionCallbacks = useMemo(
    () => ({
      onCountChange: (count: number | null) => {
        if (isMountedRef.current && activeSectionRef.current === section) {
          setItemCount(count);
        }
      },
      onRefreshingChange: (refreshing: boolean) => {
        if (isMountedRef.current && activeSectionRef.current === section) {
          setIsRefreshing(refreshing);
        }
      },
    }),
    [section],
  );

  const meta = BILLING_SECTION_META[section];

  const handleRefresh = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  const sharedProps = {
    records,
    selectedAccountId,
    citiesByCode,
    refreshTrigger,
    onRecordUpsert: handleRecordUpsert,
    onBatchRefresh: handleBatchRefresh,
    onSelectAccount: setSelectedAccountId,
    onCountChange: sectionCallbacks.onCountChange,
    onRefreshingChange: sectionCallbacks.onRefreshingChange,
  };

  const badgeLabel =
    section === 'deposits'
      ? `${pendingDeposits.length} pending`
      : itemCount !== null
        ? `${itemCount} ${meta.countLabel}`
        : '...';

  return (
    <VStack gap={6}>
      <Card padding={5}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={4}>
          <VStack gap={1}>
            <HStack gap={2} vAlign="center">
              <Token size="sm" color="blue" label="Billing" />
              <Token size="sm" color="teal" label={meta.tokenLabel} />
            </HStack>
            <Heading level={1}>{meta.title}</Heading>
            <Text type="supporting">{meta.subtitle}</Text>
          </VStack>

          <HStack gap={3} vAlign="center">
            {section !== 'advances' && (
              <Badge variant="neutral" label={badgeLabel} />
            )}
            <Button
              size="sm"
              variant="secondary"
              label="Refresh"
              isLoading={isRefreshing}
              isDisabled={isRefreshing}
              onClick={handleRefresh}
            />
          </HStack>
        </HStack>
      </Card>

      {(section === 'accounts' || section === 'payments') && pendingDeposits.length > 0 && (
        <Card variant="muted" padding={4}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <StatusLabel
                variant="warning"
                label={`${pendingDeposits.length} deposit ${pendingDeposits.length === 1 ? 'order' : 'orders'} pending`}
              />
              {depositSummaryText && <Text type="supporting">{depositSummaryText}</Text>}
            </HStack>
            <Button
              size="sm"
              variant="primary"
              label="Process deposits"
              onClick={() => navigate(RoutePath.BILLING_DEPOSITS)}
            />
          </HStack>
        </Card>
      )}

      {(section === 'accounts' || section === 'payments') && unpaidSurcharges.length > 0 && (
        <Card variant="muted" padding={4}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <StatusLabel
                variant="warning"
                label={`${unpaidSurcharges.length} post-survey ${unpaidSurcharges.length === 1 ? 'surcharge' : 'surcharges'} awaiting payment`}
              />
              <Text type="supporting">
                Confirmed by Tech-Lead and required before network activation.
              </Text>
            </HStack>
            <Button
              size="sm"
              variant="primary"
              label="Collect surcharges"
              onClick={() => navigate(RoutePath.BILLING_SURCHARGES)}
            />
          </HStack>
        </Card>
      )}

      {(section === 'accounts' || section === 'payments') && (
        <BillingRegistrySection
          key={section}
          initialStatusFilter={section === 'payments' ? 'Unpaid' : 'ALL'}
          {...sharedProps}
        />
      )}

      {(section === 'accounts' || section === 'payments') && paidSurcharges.length > 0 && (
        <Card padding={6}>
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
              <VStack gap={0.5}>
                <Heading level={3}>Collected Post-Survey Surcharges (Billing History)</Heading>
                <Text type="supporting">
                  Surcharges already collected at Billing. Connected orders also include a settled initial invoice in the Billing Registry above.
                </Text>
              </VStack>
              <HStack gap={2} vAlign="center">
                <Badge variant="neutral" label={`${paidSurcharges.length} paid`} />
                <Button
                  size="sm"
                  variant="secondary"
                  label="Open Surcharges"
                  onClick={() => navigate(RoutePath.BILLING_SURCHARGES)}
                />
              </HStack>
            </HStack>
            <Table<SurchargeHistoryRow>
              aria-label="Collected Post-Survey Surcharges History"
              density="compact"
              dividers="rows"
              idKey="code"
              columns={surchargeHistoryColumns}
              data={paidSurcharges as SurchargeHistoryRow[]}
            />
          </VStack>
        </Card>
      )}
      {section === 'deposits' && (
        <DepositsSection role="Billing" refreshTrigger={refreshTrigger} onChanged={handleRefresh} />
      )}
      {section === 'advances' && (
        <AdvancesSection role="Billing" refreshTrigger={refreshTrigger + creditRefresh} onChanged={handleRefresh} />
      )}
      {section === 'surcharges' && (
        <BillingSurchargesSection
          refreshTrigger={refreshTrigger}
          onCountChange={sectionCallbacks.onCountChange}
          onRefreshingChange={sectionCallbacks.onRefreshingChange}
          onChanged={handleRefresh}
        />
      )}

      <WorkflowReportsDialog
        orderCode={reportOrderCode}
        isOpen={reportOrderCode !== null}
        onClose={() => setReportOrderCode(null)}
      />
    </VStack>
  );
}
