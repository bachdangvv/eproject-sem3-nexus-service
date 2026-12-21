/**
 * Shared connection lifecycle request queue (Suspend / Reactivate / Terminate).
 * Embedded in Connections sub-view for Retail/Technical/TechLead and rendered standalone for Admin.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Code } from '@astryxdesign/core/Code';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import {
  ApiErrorBanner,
  CopyableId,
  ServiceTypeToken,
  StatusLabel,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import {
  approveLifecycleRequest,
  getLifecycleRequests,
  rejectLifecycleRequest,
} from '../../services/operationsApi';
import {
  ApiError,
  type ConnectionLifecycleRequestView,
  type LifecycleRequestAction,
  type LifecycleRequestStatus,
  type ServiceTypeCode,
} from '../../types/nexus';

type LifecycleRequestRow = ConnectionLifecycleRequestView & Record<string, unknown>;

export interface LifecycleRequestsPanelProps {
  roleMode: 'retail' | 'technical' | 'techlead' | 'admin';
  refreshTrigger: number;
  embedded?: boolean;
  onCountChange?: (count: number | null) => void;
  onRefreshingChange?: (refreshing: boolean) => void;
  onMutated?: () => void;
}

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'Pending', label: 'Pending Review' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Rejected', label: 'Rejected' },
];

const ACTION_OPTIONS = [
  { value: 'ALL', label: 'All Actions' },
  { value: 'Suspend', label: 'Suspend' },
  { value: 'Reactivate', label: 'Reactivate' },
  { value: 'Terminate', label: 'Terminate' },
];

function extractError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

function renderRequestStatus(status: LifecycleRequestStatus) {
  switch (status) {
    case 'Pending':
      return <StatusLabel variant="warning" label="Pending" />;
    case 'Approved':
      return <StatusLabel variant="success" label="Approved" />;
    case 'Rejected':
      return <StatusLabel variant="error" label="Rejected" />;
  }
}

function renderActionToken(action: LifecycleRequestAction) {
  switch (action) {
    case 'Suspend':
      return <Token size="sm" color="orange" label="Suspend" />;
    case 'Reactivate':
      return <Token size="sm" color="green" label="Reactivate" />;
    case 'Terminate':
      return <Token size="sm" color="red" label="Terminate" />;
  }
}

export function LifecycleRequestsPanel({
  roleMode,
  refreshTrigger,
  embedded = false,
  onCountChange,
  onRefreshingChange,
  onMutated,
}: LifecycleRequestsPanelProps): JSX.Element {
  const toast = useToast();
  const canReview = roleMode === 'admin' || roleMode === 'techlead';

  const [requests, setRequests] = useState<ConnectionLifecycleRequestView[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [detailTarget, setDetailTarget] = useState<ConnectionLifecycleRequestView | null>(null);
  const [approveTarget, setApproveTarget] = useState<ConnectionLifecycleRequestView | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ConnectionLifecycleRequestView | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const lastRefreshTriggerRef = useRef(refreshTrigger);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const trimmedSearch = searchInput.trim();
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(trimmedSearch), 300);
    return () => window.clearTimeout(timer);
  }, [trimmedSearch]);

  const fetchRequests = useCallback(
    async (status: string, action: string, silent = false) => {
      if (!isMountedRef.current) return;
      const seq = ++requestSeqRef.current;
      if (silent) {
        onRefreshingChange?.(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const data = await getLifecycleRequests({
          status: status === 'ALL' ? undefined : status,
          action: action === 'ALL' ? undefined : action,
        });
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setRequests(data);
        if (status === 'ALL' && action === 'ALL') {
          onCountChange?.(data.length);
        }
      } catch (err) {
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setLoadError(extractError(err, 'Failed to load lifecycle requests.'));
      } finally {
        if (isMountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
          onRefreshingChange?.(false);
        }
      }
    },
    [onCountChange, onRefreshingChange],
  );

  useEffect(() => {
    const isSilent =
      hasLoadedOnceRef.current && refreshTrigger !== lastRefreshTriggerRef.current;
    lastRefreshTriggerRef.current = refreshTrigger;
    hasLoadedOnceRef.current = true;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled && isMountedRef.current) {
        return fetchRequests(statusFilter, actionFilter, isSilent);
      }
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [actionFilter, fetchRequests, refreshTrigger, statusFilter]);

  const filteredRequests = useMemo<LifecycleRequestRow[]>(() => {
    const needle = debouncedSearch.toLowerCase();
    return requests
      .filter((req) => {
        if (!needle) return true;
        return (
          String(req.id).includes(needle) ||
          (req.accountId ? req.accountId.toLowerCase().includes(needle) : false) ||
          req.customerName.toLowerCase().includes(needle) ||
          req.planName.toLowerCase().includes(needle) ||
          req.action.toLowerCase().includes(needle) ||
          (req.reason ? req.reason.toLowerCase().includes(needle) : false) ||
          (req.requestedByName ? req.requestedByName.toLowerCase().includes(needle) : false) ||
          (req.reviewedByName ? req.reviewedByName.toLowerCase().includes(needle) : false)
        );
      })
      .map((req) => ({ ...req }));
  }, [debouncedSearch, requests]);

  const pagination = useClientPagination(filteredRequests, {
    resetKey: `${statusFilter}::${actionFilter}::${debouncedSearch}`,
  });

  const handleConfirmApprove = async (e: FormEvent) => {
    e.preventDefault();
    if (!approveTarget || reviewLoading) return;
    if (reviewNote.trim().length > 500) {
      setReviewError('Review note must not exceed 500 characters.');
      return;
    }
    setReviewError(null);
    setReviewLoading(true);
    try {
      const updated = await approveLifecycleRequest(approveTarget.id, {
        note: reviewNote.trim() || null,
      });
      if (!isMountedRef.current) return;
      setApproveTarget(null);
      setReviewNote('');
      toast({
        body: `Approved ${updated.action.toLowerCase()} request #${updated.id} for ${updated.accountId || `CONN-${updated.connectionId}`}.`,
      });
      await fetchRequests(statusFilter, actionFilter, true);
      onMutated?.();
    } catch (err) {
      if (!isMountedRef.current) return;
      setReviewError(extractError(err, 'Failed to approve lifecycle request.'));
    } finally {
      if (isMountedRef.current) setReviewLoading(false);
    }
  };

  const handleConfirmReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || reviewLoading) return;
    if (reviewNote.trim().length > 500) {
      setReviewError('Rejection note must not exceed 500 characters.');
      return;
    }
    setReviewError(null);
    setReviewLoading(true);
    try {
      const updated = await rejectLifecycleRequest(rejectTarget.id, {
        note: reviewNote.trim() || null,
      });
      if (!isMountedRef.current) return;
      setRejectTarget(null);
      setReviewNote('');
      toast({ body: `Rejected ${updated.action.toLowerCase()} request #${updated.id}.` });
      await fetchRequests(statusFilter, actionFilter, true);
      onMutated?.();
    } catch (err) {
      if (!isMountedRef.current) return;
      setReviewError(extractError(err, 'Failed to reject lifecycle request.'));
    } finally {
      if (isMountedRef.current) setReviewLoading(false);
    }
  };

  const columns: TableColumn<LifecycleRequestRow>[] = [
    {
      key: 'id',
      header: 'ID',
      width: pixel(60),
      renderCell: (row) => <Code>{`#${row.id}`}</Code>,
    },
    {
      key: 'connection',
      header: 'Connection',
      width: proportional(1.5, { minWidth: 205 }),
      renderCell: (row) => (
        <VStack gap={0.5} hAlign="start">
          {row.accountId ? (
            <CopyableId value={row.accountId} label="Account ID" />
          ) : (
            <Code>{`CONN-${row.connectionId}`}</Code>
          )}
          <HStack gap={1.5} vAlign="center" wrap="wrap">
            <Text weight="semibold">{row.customerName}</Text>
            <ServiceTypeToken type={row.serviceType as ServiceTypeCode} />
          </HStack>
        </VStack>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      width: pixel(110),
      renderCell: (row) => (
        <VStack gap={0.5} hAlign="start">
          {renderActionToken(row.action)}
          <Text type="supporting" size="sm">
            {row.requestedByRole || 'Staff'}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(100),
      renderCell: (row) => renderRequestStatus(row.status),
    },
    {
      key: 'reason',
      header: 'Reason / Note',
      width: proportional(1.4, { minWidth: 140 }),
      renderCell: (row) => (
        <Text type="supporting" maxLines={2}>
          {row.reason || '—'}
        </Text>
      ),
    },
    {
      key: 'audit',
      header: 'Timeline',
      width: pixel(175),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text type="supporting">
            {`${row.requestedByName || 'Staff'} · `}
            <Timestamp value={row.requestedAt} format="relative" />
          </Text>
          {row.reviewedAt && (
            <Text type="supporting">
              {`Reviewed by ${row.reviewedByName || 'Staff'} · `}
              <Timestamp value={row.reviewedAt} format="relative" />
            </Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(104),
      align: 'end',
      renderCell: (row) => (
        <Button
          size="sm"
          variant="secondary"
          label="View"
          onClick={() => setDetailTarget(row)}
        />
      ),
    },
  ];

  const hasActiveFilters = statusFilter !== 'ALL' || actionFilter !== 'ALL' || Boolean(searchInput);

  const innerContent = (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Selector
            label="Request Status"
            isLabelHidden
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={setStatusFilter}
          />
          <Selector
            label="Requested Action"
            isLabelHidden
            options={ACTION_OPTIONS}
            value={actionFilter}
            onChange={setActionFilter}
          />
          <TextInput
            type="search"
            label="Search Lifecycle Requests"
            isLabelHidden
            placeholder="Search account, customer, requester..."
            startIcon={<Icon icon="search" />}
            value={searchInput}
            onChange={setSearchInput}
            hasClear
            width={260}
          />
        </HStack>

        {hasActiveFilters && (
          <Button
            size="sm"
            variant="ghost"
            label="Reset filters"
            onClick={() => {
              setStatusFilter('ALL');
              setActionFilter('ALL');
              setSearchInput('');
            }}
          />
        )}
      </HStack>

      <ApiErrorBanner
        title="Failed to load lifecycle requests"
        error={loadError}
        onDismiss={() => setLoadError(null)}
      />

      {loading ? (
        <Center padding={8}>
          <VStack gap={3} hAlign="center">
            <Spinner size="lg" label="Loading lifecycle requests..." />
            <Text type="supporting">Fetching connection lifecycle requests...</Text>
          </VStack>
        </Center>
      ) : filteredRequests.length === 0 ? (
        <EmptyState
          title="No lifecycle requests found"
          description={
            hasActiveFilters
              ? 'No requests match your current status, action, or search filters.'
              : canReview
                ? 'Suspend, reactivation, and termination requests submitted by Retail or Technical will appear here.'
                : 'Open any connection in the Connections view to submit a Suspend, Reactivate, or Terminate request.'
          }
          icon={<Icon icon="info" />}
        />
      ) : (
        <VStack gap={3}>
          <Table<LifecycleRequestRow>
            aria-label="Connection Lifecycle Requests"
            density="compact"
            dividers="rows"
            hasHover
            idKey="id"
            data={pagination.paginatedItems}
            columns={columns}
            rowIndexStart={pagination.rowIndexStart}
            rowCount={pagination.totalItems}
          />
          <TablePaginationFooter
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
            label="Lifecycle requests pagination"
          />
        </VStack>
      )}

      {/* Request Details Drawer */}
      <Drawer
        isOpen={Boolean(detailTarget)}
        onOpenChange={(open) => {
          if (!open) setDetailTarget(null);
        }}
        purpose="info"
        label={detailTarget ? `Lifecycle Request #${detailTarget.id}` : 'Lifecycle Request Details'}
        width={500}
      >
        <Layout
          header={
            <DrawerHeader
              title={detailTarget ? `Lifecycle Request #${detailTarget.id}` : 'Lifecycle Request'}
              subtitle={detailTarget ? detailTarget.customerName : undefined}
              endContent={detailTarget ? renderRequestStatus(detailTarget.status) : undefined}
              onOpenChange={(open) => {
                if (!open) setDetailTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {detailTarget && (
                <VStack gap={4}>
                  <MetadataList columns={2} title={<Heading level={4}>Request Summary</Heading>}>
                    <MetadataListItem label="Request ID">
                      <Code>{`#${detailTarget.id}`}</Code>
                    </MetadataListItem>
                    <MetadataListItem label="Requested Action">
                      {renderActionToken(detailTarget.action)}
                    </MetadataListItem>
                    <MetadataListItem label="Account ID">
                      {detailTarget.accountId ? (
                        <CopyableId value={detailTarget.accountId} label="Account ID" />
                      ) : (
                        <Code>{`CONN-${detailTarget.connectionId}`}</Code>
                      )}
                    </MetadataListItem>
                    <MetadataListItem label="Current Line Status">
                      {detailTarget.currentConnectionStatus === 'Active' ? (
                        <StatusLabel variant="success" label="Active" />
                      ) : detailTarget.currentConnectionStatus === 'TemporarilyInactive' ? (
                        <StatusLabel variant="warning" label="Suspended" />
                      ) : (
                        <StatusLabel variant="error" label="Terminated" />
                      )}
                    </MetadataListItem>
                    <MetadataListItem label="Customer">
                      {detailTarget.customerName}
                    </MetadataListItem>
                    <MetadataListItem label="Service Type">
                      <ServiceTypeToken type={detailTarget.serviceType as ServiceTypeCode} />
                    </MetadataListItem>
                    <MetadataListItem label="Service Plan">
                      {detailTarget.planName}
                    </MetadataListItem>
                    <MetadataListItem label="Requested By">
                      {detailTarget.requestedByName
                        ? `${detailTarget.requestedByName}${detailTarget.requestedByRole ? ` (${detailTarget.requestedByRole})` : ''}`
                        : 'Staff'}
                    </MetadataListItem>
                    <MetadataListItem label="Requested At">
                      <Timestamp value={detailTarget.requestedAt} format="date_time" />
                    </MetadataListItem>
                    <MetadataListItem label="Reviewed By">
                      {detailTarget.reviewedByName || 'Pending review'}
                    </MetadataListItem>
                    {detailTarget.reviewedAt && (
                      <MetadataListItem label="Reviewed At">
                        <Timestamp value={detailTarget.reviewedAt} format="date_time" />
                      </MetadataListItem>
                    )}
                    <MetadataListItem label="Request Reason">
                      {detailTarget.reason || '—'}
                    </MetadataListItem>
                    {detailTarget.reviewNote && (
                      <MetadataListItem label="Review Note">
                        {detailTarget.reviewNote}
                      </MetadataListItem>
                    )}
                  </MetadataList>
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <HStack gap={2} vAlign="center">
                  {canReview && detailTarget?.status === 'Pending' && (
                    <>
                      <Button
                        variant="destructive"
                        label="Reject"
                        isDisabled={reviewLoading}
                        onClick={() => {
                          const target = detailTarget;
                          setDetailTarget(null);
                          setReviewError(null);
                          setReviewNote('');
                          setRejectTarget(target);
                        }}
                      />
                      <Button
                        variant="primary"
                        label={`Approve ${detailTarget.action}`}
                        isDisabled={reviewLoading}
                        onClick={() => {
                          const target = detailTarget;
                          setDetailTarget(null);
                          setReviewError(null);
                          setReviewNote('');
                          setApproveTarget(target);
                        }}
                      />
                    </>
                  )}
                </HStack>
                <Button
                  variant="secondary"
                  label="Close"
                  onClick={() => setDetailTarget(null)}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>

      {/* Approve Confirmation Dialog */}
      {canReview && (
        <Dialog
          isOpen={Boolean(approveTarget)}
          onOpenChange={(open) => {
            if (!reviewLoading && !open) setApproveTarget(null);
          }}
          purpose="form"
          width={480}
        >
          <Layout
            header={
              <DialogHeader
                title={
                  approveTarget
                    ? `Approve ${approveTarget.action} #${approveTarget.id}`
                    : 'Approve Lifecycle Request'
                }
                subtitle="Confirm applying this connection status change immediately."
                onOpenChange={(open) => {
                  if (!reviewLoading && !open) setApproveTarget(null);
                }}
              />
            }
            content={
              <LayoutContent>
                {approveTarget && (
                  <VStack gap={4}>
                    <ApiErrorBanner
                      title="Approval failed"
                      error={reviewError}
                      onDismiss={() => setReviewError(null)}
                    />
                    <Banner
                      status={approveTarget.action === 'Terminate' ? 'error' : 'info'}
                      container="card"
                      collapsible={false}
                      title={
                        approveTarget.action === 'Terminate'
                          ? 'Irreversible Connection Closure'
                          : `Execute ${approveTarget.action}`
                      }
                      description={
                        approveTarget.action === 'Terminate'
                          ? 'Approving permanently closes this subscriber line and notifies Billing to settle any refundable security deposit.'
                          : approveTarget.action === 'Suspend'
                            ? 'Approving transitions the connection to Temporarily Inactive immediately.'
                            : 'Approving restores the connection to Active immediately.'
                      }
                    />
                    <MetadataList columns={2}>
                      <MetadataListItem label="Account ID">
                        {approveTarget.accountId || `CONN-${approveTarget.connectionId}`}
                      </MetadataListItem>
                      <MetadataListItem label="Customer">
                        {approveTarget.customerName}
                      </MetadataListItem>
                      <MetadataListItem label="Requested By">
                        {approveTarget.requestedByName || 'Staff'}
                      </MetadataListItem>
                      <MetadataListItem label="Reason">
                        {approveTarget.reason || '—'}
                      </MetadataListItem>
                    </MetadataList>
                    <form id="approve-lifecycle-request-form" onSubmit={handleConfirmApprove}>
                      <FormLayout>
                        <TextArea
                          label="Approval Note"
                          placeholder="Optional review note for the audit log..."
                          value={reviewNote}
                          onChange={setReviewNote}
                          rows={2}
                          maxLength={500}
                          isOptional
                          width="100%"
                        />
                      </FormLayout>
                    </form>
                  </VStack>
                )}
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <HStack gap={2} hAlign="end">
                  <Button
                    variant="ghost"
                    label="Cancel"
                    isDisabled={reviewLoading}
                    onClick={() => setApproveTarget(null)}
                  />
                  <Button
                    type="submit"
                    form="approve-lifecycle-request-form"
                    variant={approveTarget?.action === 'Terminate' ? 'destructive' : 'primary'}
                    label="Confirm Approval"
                    isLoading={reviewLoading}
                    isDisabled={reviewLoading}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </Dialog>
      )}

      {/* Reject Confirmation Dialog */}
      {canReview && (
        <Dialog
          isOpen={Boolean(rejectTarget)}
          onOpenChange={(open) => {
            if (!reviewLoading && !open) setRejectTarget(null);
          }}
          purpose="form"
          width={480}
        >
          <Layout
            header={
              <DialogHeader
                title={
                  rejectTarget
                    ? `Reject ${rejectTarget.action} #${rejectTarget.id}`
                    : 'Reject Lifecycle Request'
                }
                subtitle="Leave connection status unchanged and record your review note."
                onOpenChange={(open) => {
                  if (!reviewLoading && !open) setRejectTarget(null);
                }}
              />
            }
            content={
              <LayoutContent>
                {rejectTarget && (
                  <VStack gap={4}>
                    <ApiErrorBanner
                      title="Rejection failed"
                      error={reviewError}
                      onDismiss={() => setReviewError(null)}
                    />
                    <MetadataList columns={2}>
                      <MetadataListItem label="Account ID">
                        {rejectTarget.accountId || `CONN-${rejectTarget.connectionId}`}
                      </MetadataListItem>
                      <MetadataListItem label="Customer">
                        {rejectTarget.customerName}
                      </MetadataListItem>
                      <MetadataListItem label="Requested Action">
                        {renderActionToken(rejectTarget.action)}
                      </MetadataListItem>
                      <MetadataListItem label="Request Reason">
                        {rejectTarget.reason || '—'}
                      </MetadataListItem>
                    </MetadataList>
                    <form id="reject-lifecycle-request-form" onSubmit={handleConfirmReject}>
                      <FormLayout>
                        <TextArea
                          label="Rejection Note"
                          placeholder="e.g. Subscriber agreed to settle overdue bill..."
                          value={reviewNote}
                          onChange={setReviewNote}
                          rows={3}
                          maxLength={500}
                          isOptional
                          width="100%"
                        />
                      </FormLayout>
                    </form>
                  </VStack>
                )}
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <HStack gap={2} hAlign="end">
                  <Button
                    variant="ghost"
                    label="Cancel"
                    isDisabled={reviewLoading}
                    onClick={() => setRejectTarget(null)}
                  />
                  <Button
                    type="submit"
                    form="reject-lifecycle-request-form"
                    variant="destructive"
                    label="Confirm Rejection"
                    isLoading={reviewLoading}
                    isDisabled={reviewLoading}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </Dialog>
      )}
    </VStack>
  );

  if (embedded) {
    return innerContent;
  }

  return <Card padding={5}>{innerContent}</Card>;
}
