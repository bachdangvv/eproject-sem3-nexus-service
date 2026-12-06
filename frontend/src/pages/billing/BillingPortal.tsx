import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { RoutePath, useRouter } from '../../router/router';
import { getBillingAccounts } from '../../services/billingApi';
import { getCities } from '../../services/catalogApi';
import { apiRequest, getCollectionTotalCount } from '../../services/apiClient';
import type { BillingView, DepositView } from '../../types/nexus';
import { ServerTruncationBanner, StatusLabel } from '../../components/StatusViews';
import { BillingRegistrySection } from './BillingRegistrySection';
import { BillingConfirmationsSection } from './BillingConfirmationsSection';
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
  const [recordsServerTotal, setRecordsServerTotal] = useState<number | null>(null);
  const [depositRecords, setDepositRecords] = useState<DepositView[]>([]);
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
          setRecordsServerTotal(getCollectionTotalCount(data));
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

    return () => {
      cancelled = true;
    };
  }, [refreshTrigger]);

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
      <Card padding={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Token size="sm" color="blue" label="Billing" />
            <Heading level={1}>{meta.title}</Heading>
          </HStack>

          <HStack gap={2} vAlign="center">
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

      {(section === 'accounts' || section === 'payments') && (
        <>
          <ServerTruncationBanner
            shown={records.length}
            total={recordsServerTotal}
            entityLabel="billing accounts"
          />
          <BillingRegistrySection
            key={section}
            initialStatusFilter={section === 'payments' ? 'Unpaid' : 'ALL'}
            {...sharedProps}
          />
        </>
      )}
      {section === 'confirmations' && (
        <BillingConfirmationsSection
          refreshTrigger={refreshTrigger}
          onCountChange={sectionCallbacks.onCountChange}
          onChanged={handleRefresh}
        />
      )}
      {section === 'deposits' && (
        <DepositsSection role="Billing" refreshTrigger={refreshTrigger} onChanged={handleRefresh} />
      )}
      {section === 'advances' && (
        <AdvancesSection role="Billing" refreshTrigger={refreshTrigger + creditRefresh} onChanged={handleRefresh} />
      )}
    </VStack>
  );
}
