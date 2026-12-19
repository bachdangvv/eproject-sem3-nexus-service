/**
 * Step 4 (Technical): Field Survey Queue (SurveyPending) routing each order to the dedicated
 * Field Survey Report page and providing quick access to the workflow drawer.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import {
  ApiErrorBanner,
  CopyableId,
  OrderStatusPill,
  ServiceTypeToken,
  formatUsd,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getTechnicalSurveyRoute } from '../../router/router';
import { getTechnicalWorkflowQueue } from '../../services/orderWorkflowApi';
import type { OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';
import type { TechnicalSectionProps } from './technicalTypes';

type SurveyQueueRow = OrderWorkflowView & Record<string, unknown> & { code: string };

export function TechnicalAssessmentsSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: TechnicalSectionProps): JSX.Element {
  const [queue, setQueue] = useState<OrderWorkflowView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drawerCode, setDrawerCode] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    onRefreshingChange(true);
    setError(null);
    try {
      const ordersData = await getTechnicalWorkflowQueue('survey');
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setQueue(ordersData);
      onCountChange(ordersData.length);
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load field survey queue.');
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
        onRefreshingChange(false);
      }
    }
  }, [onCountChange, onRefreshingChange]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
      requestSeqRef.current += 1;
    };
  }, [load, refreshTrigger]);

  const queueRows: SurveyQueueRow[] = useMemo(
    () => queue.map((wf) => ({ ...wf, code: wf.order.code })),
    [queue],
  );
  const pagination = useClientPagination(queueRows, { defaultPageSize: 10 });

  const columns: TableColumn<SurveyQueueRow>[] = [
    {
      key: 'code',
      header: 'Order',
      width: pixel(215),
      renderCell: (wf) => {
        const lastSurvey = wf.surveyReports[wf.surveyReports.length - 1];
        return (
          <VStack gap={1}>
            <CopyableId value={wf.order.code} label="Order Code" />
            <HStack gap={1.5} vAlign="center" wrap="wrap">
              <ServiceTypeToken type={wf.order.request.type} />
              <OrderStatusPill status={wf.order.status} />
              {lastSurvey?.decision === 'RejectedForResurvey' && (
                <Token size="sm" color="red" label="Re-Survey Requested" />
              )}
            </HStack>
          </VStack>
        );
      },
    },
    {
      key: 'customer',
      header: 'Customer & Address',
      width: proportional(1.4, { minWidth: 200 }),
      renderCell: (wf) => (
        <VStack gap={0.5}>
          <Text weight="medium">{wf.order.request.customerName}</Text>
          <Text type="supporting">
            {`${wf.order.request.address} (City ${wf.order.request.cityCode})`}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'plan',
      header: 'Plan & Equipment',
      width: proportional(1.5, { minWidth: 210 }),
      renderCell: (wf) => {
        const lastSurvey = wf.surveyReports[wf.surveyReports.length - 1];
        return (
          <VStack gap={0.5}>
            <Text hasTabularNumbers>
              {`${wf.order.request.planName} × ${wf.order.request.connectionCount ?? 1}`}
            </Text>
            <Text type="supporting" hasTabularNumbers>
              {`Equipment: ${wf.requestedProductName || 'None'} · Deposit Confirmed: ${formatUsd(wf.depositCollected)}`}
            </Text>
            {lastSurvey?.reviewNote && (
              <Text type="supporting">{`Tech Lead note: ${lastSurvey.reviewNote}`}</Text>
            )}
          </VStack>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(195),
      align: 'end',
      renderCell: (wf) => {
        const menuItems: DropdownMenuOption[] = [
          {
            id: 'workflow',
            label: 'View Workflow',
            onClick: () => setDrawerCode(wf.order.code),
          },
        ];
        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
            <Button
              size="sm"
              variant="primary"
              label="Submit Survey"
              href={getTechnicalSurveyRoute(wf.order.code)}
            />
            <MoreMenu
              size="sm"
              variant="ghost"
              alignment="end"
              label="More actions"
              items={menuItems}
            />
          </HStack>
        );
      },
    },
  ];

  return (
    <VStack gap={4}>
      <ApiErrorBanner title="Survey queue error" error={error} onDismiss={() => setError(null)} />

      {loading ? (
        <HStack gap={2} vAlign="center">
          <Spinner size="md" label="Loading..." />
          <Text type="supporting">Loading...</Text>
        </HStack>
      ) : queue.length === 0 ? (
        <Card padding={6}>
          <EmptyState title="No pending surveys" icon={<Icon icon="info" />} />
        </Card>
      ) : (
        <Card padding={4}>
          <VStack gap={3}>
            <Table<SurveyQueueRow>
              aria-label="Pending Field Surveys"
              idKey="code"
              density="compact"
              dividers="rows"
              columns={columns}
              data={pagination.paginatedItems}
              rowIndexStart={pagination.rowIndexStart}
              rowCount={pagination.totalItems}
            />
            <TablePaginationFooter
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              label="Field survey queue pagination"
            />
          </VStack>
        </Card>
      )}

      <OrderWorkflowDrawer orderCode={drawerCode} onClose={() => setDrawerCode(null)} />
    </VStack>
  );
}
