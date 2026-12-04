import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ActionIconButton } from '../../components/ActionIconButton';
import { ApiErrorBanner, CopyableId, formatUsd, OrderStatusPill } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { WorkflowReportsDialog } from '../../components/WorkflowReportsDialog';
import { useClientPagination } from '../../hooks/useClientPagination';
import { collectSurchargePayment, getBillingSurcharges } from '../../services/workflowApi';
import { ApiError, type OrderWorkflowView } from '../../types/nexus';

type SurchargeRow = OrderWorkflowView & Record<string, unknown>;

export function BillingSurchargesSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
  onChanged,
}: {
  refreshTrigger: number;
  onCountChange?: (count: number | null) => void;
  onRefreshingChange?: (refreshing: boolean) => void;
  onChanged?: () => void;
}): JSX.Element {
  const toast = useToast();
  const [filter, setFilter] = useState<'UNPAID' | 'PAID' | 'ALL'>('UNPAID');
  const [allItems, setAllItems] = useState<OrderWorkflowView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [collectTarget, setCollectTarget] = useState<OrderWorkflowView | null>(null);
  const [method, setMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [collecting, setCollecting] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);
  const [reportCode, setReportCode] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    onRefreshingChange?.(true);
    setError(null);
    try {
      const data = await getBillingSurcharges();
      setAllItems(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load post-survey surcharges.');
    } finally {
      setLoading(false);
      onRefreshingChange?.(false);
    }
  }, [onRefreshingChange]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData, refreshTrigger]);

  const unpaidCount = useMemo(() => allItems.filter((i) => !i.surchargePaid).length, [allItems]);
  const paidCount = useMemo(() => allItems.filter((i) => i.surchargePaid).length, [allItems]);
  const items = useMemo(() => {
    if (filter === 'UNPAID') return allItems.filter((i) => !i.surchargePaid);
    if (filter === 'PAID') return allItems.filter((i) => i.surchargePaid);
    return allItems;
  }, [allItems, filter]);

  useEffect(() => {
    onCountChange?.(items.length);
  }, [items.length, onCountChange]);

  async function handleCollect() {
    if (!collectTarget) return;
    const willEmptyUnpaid = unpaidCount <= 1;
    setCollecting(true);
    setCollectError(null);
    try {
      await collectSurchargePayment(collectTarget.code, {
        method,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
      });
      toast({
        body: `Collected ${formatUsd(collectTarget.surchargeTotalAmount)} surcharge for ${collectTarget.code}.`,
      });
      setCollectTarget(null);
      setReference('');
      setNote('');
      if (willEmptyUnpaid && filter === 'UNPAID') {
        setFilter('PAID');
      }
      await loadData();
      onChanged?.();
    } catch (err) {
      setCollectError(err instanceof ApiError ? err.message : 'Unable to collect surcharge.');
    } finally {
      setCollecting(false);
    }
  }

  const rows = items as SurchargeRow[];
  const pagination = useClientPagination(rows, { resetKey: filter });

  const columns: TableColumn<SurchargeRow>[] = [
    {
      key: 'code',
      header: 'Order ID',
      width: pixel(190),
      renderCell: (row) => <CopyableId value={row.code} label="Order ID" />,
    },
    {
      key: 'customer',
      header: 'Customer',
      width: proportional(1.4),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.customerName}</Text>
          <Text type="supporting">
            {row.customerCode} · {row.customerPhone}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Order Status',
      width: pixel(165),
      renderCell: (row) => <OrderStatusPill status={row.status} />,
    },
    {
      key: 'surcharge',
      header: 'Post-Survey Surcharge',
      width: proportional(1.5),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold" hasTabularNumbers>
            {formatUsd(row.surchargeTotalAmount)}
          </Text>
          <Text type="supporting" hasTabularNumbers>
            Subtotal {formatUsd(row.surchargeSubtotal)} + Tax {formatUsd(row.surchargeTaxAmount)}
          </Text>
          {row.survey?.confirmedCableTier && (
            <Text type="supporting">Cable tier: {row.survey.confirmedCableTier}</Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'paymentState',
      header: 'Payment / Receipt',
      width: pixel(210),
      renderCell: (row) =>
        row.surchargePaid ? (
          <VStack gap={0.5}>
            <Token size="sm" color="green" label="Paid" />
            <Text type="supporting">
              {row.surchargePaymentMethod || 'Cash'}
              {row.surchargePaymentReference ? ` · ${row.surchargePaymentReference}` : ''}
            </Text>
            {row.surchargePaidAt && (
              <Timestamp value={row.surchargePaidAt} format="date_time" timezoneID="UTC" isTimezoneShown />
            )}
          </VStack>
        ) : (
          <Token size="sm" color="red" label="Awaiting Payment" />
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(104),
      align: 'end',
      renderCell: (row) => (
        <HStack gap={1.5} hAlign="end" wrap="nowrap">
          <ActionIconButton
            action="reports"
            variant="secondary"
            label="View & Print Reports"
            onClick={() => setReportCode(row.code)}
          />
          {!row.surchargePaid && (
            <ActionIconButton
              action="pay"
              variant="primary"
              label="Collect Surcharge"
              onClick={() => {
                setCollectTarget(row);
                setMethod('Cash');
                setReference(`SUR-${row.code}`);
                setNote('');
                setCollectError(null);
              }}
            />
          )}
        </HStack>
      ),
    },
  ];

  return (
    <Card padding={6}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Filter surcharges"
            value={filter}
            onChange={(val) => setFilter(val as 'UNPAID' | 'PAID' | 'ALL')}
          >
            <SegmentedControlItem value="UNPAID" label={`Awaiting Payment (${unpaidCount})`} />
            <SegmentedControlItem value="PAID" label={`Paid History (${paidCount})`} />
            <SegmentedControlItem value="ALL" label={`All Surcharges (${allItems.length})`} />
          </SegmentedControl>
          <Badge variant="neutral" label={`${items.length} orders`} />
        </HStack>

        <ApiErrorBanner title="Surcharge load error" error={error} onDismiss={() => setError(null)} />

        {loading && items.length === 0 ? (
          <Center padding={6}>
            <Spinner size="lg" label="Loading post-survey surcharges..." />
          </Center>
        ) : (
          <>
            <Table<SurchargeRow>
              aria-label="Post-Survey Surcharges Table"
              density="compact"
              dividers="rows"
              idKey="code"
              columns={columns}
              data={pagination.paginatedItems}
              rowIndexStart={pagination.rowIndexStart}
              rowCount={pagination.totalItems}
              emptyState={
                <EmptyState
                  title="No matching post-survey surcharges"
                  description="Extra cable and material surcharges confirmed by Tech-Lead appear here for collection."
                  icon={<Icon icon="info" />}
                  isCompact
                />
              }
            />
            <TablePaginationFooter
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              label="Surcharges pagination"
            />
          </>
        )}
      </VStack>

      <Dialog
        isOpen={!!collectTarget}
        onOpenChange={(open) => {
          if (!open && !collecting) setCollectTarget(null);
        }}
        purpose="form"
        width={480}
      >
        <Layout
          header={
            <DialogHeader
              title={collectTarget ? `Collect Surcharge · ${collectTarget.code}` : 'Collect Surcharge'}
              subtitle="Collect Tech-Lead confirmed cable & material surcharge before network activation."
              onOpenChange={(open) => {
                if (!open && !collecting) setCollectTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {collectTarget && (
                <VStack gap={3}>
                  <ApiErrorBanner
                    title="Collection failed"
                    error={collectError}
                    onDismiss={() => setCollectError(null)}
                  />
                  <MetadataList columns={2}>
                    <MetadataListItem label="Customer">{collectTarget.customerName}</MetadataListItem>
                    <MetadataListItem label="Cable + Material">
                      {formatUsd(collectTarget.surchargeSubtotal)}
                    </MetadataListItem>
                    <MetadataListItem label="Service Tax (12.24%)">
                      {formatUsd(collectTarget.surchargeTaxAmount)}
                    </MetadataListItem>
                    <MetadataListItem label="Total Surcharge Due">
                      <Text weight="semibold">{formatUsd(collectTarget.surchargeTotalAmount)}</Text>
                    </MetadataListItem>
                  </MetadataList>
                  <FormLayout>
                    <Selector
                      label="Payment Method"
                      value={method}
                      onChange={setMethod}
                      options={[
                        { value: 'Cash', label: 'Cash' },
                        { value: 'BankTransfer', label: 'Bank Transfer' },
                        { value: 'Cheque', label: 'Cheque' },
                        { value: 'Card', label: 'Card' },
                      ]}
                    />
                    <TextInput
                      label="Receipt / Transaction Reference"
                      value={reference}
                      onChange={setReference}
                      placeholder="e.g. SUR-B0000000007"
                    />
                    <TextInput
                      label="Teller Note (optional)"
                      value={note}
                      onChange={setNote}
                      placeholder="Billing counter receipt notes..."
                    />
                  </FormLayout>
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="secondary"
                  label="Cancel"
                  isDisabled={collecting}
                  onClick={() => setCollectTarget(null)}
                />
                <Button
                  variant="primary"
                  label="Confirm Payment"
                  isLoading={collecting}
                  onClick={() => void handleCollect()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <WorkflowReportsDialog
        orderCode={reportCode}
        isOpen={reportCode !== null}
        onClose={() => setReportCode(null)}
      />
    </Card>
  );
}
