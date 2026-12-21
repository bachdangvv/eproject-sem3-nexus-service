import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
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
import { ApiErrorBanner, CopyableId, ServerTruncationBanner } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getCollectionTotalCount } from '../../services/apiClient';
import {
  getEquipmentAssignments,
  getStockMovements,
  replaceEquipmentAssignment,
  returnEquipmentAssignment,
} from '../../services/inventoryApi';
import {
  ApiError,
  type EquipmentAssignmentView,
  type EquipmentStockView,
  type StockMovementView,
} from '../../types/nexus';

type MovementRow = StockMovementView & Record<string, unknown>;
type AssignmentRow = EquipmentAssignmentView & Record<string, unknown>;

export function StockLedgerPanel({ refreshTrigger }: { refreshTrigger: number }): JSX.Element {
  const [items, setItems] = useState<StockMovementView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [movementType, setMovementType] = useState('ALL');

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
    setError(null);
    try {
      const data = await getStockMovements({ movementType, page: 1, pageSize: 200 });
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setItems(data);
      setServerTotal(getCollectionTotalCount(data));
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof ApiError ? err.message : 'Unable to load stock movements.');
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [movementType]);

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

  const rows = items as MovementRow[];
  const pagination = useClientPagination(rows, { resetKey: movementType });

  const columns: TableColumn<MovementRow>[] = [
    {
      key: 'createdAt',
      header: 'Timestamp (UTC)',
      width: pixel(175),
      renderCell: (m) => <Timestamp value={m.createdAt} format="date_time" timezoneID="UTC" isTimezoneShown />,
    },
    {
      key: 'productName',
      header: 'Product / Serial',
      width: proportional(1.5, { minWidth: 180 }),
      renderCell: (m) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{m.productName}</Text>
          {m.serialNumber && <Text type="supporting">SN: {m.serialNumber}</Text>}
        </VStack>
      ),
    },
    {
      key: 'movementType',
      header: 'Movement',
      width: pixel(140),
      renderCell: (m) => (
        <Token
          size="sm"
          color={m.quantityDelta >= 0 ? 'green' : 'orange'}
          label={`${m.movementType} (${m.quantityDelta >= 0 ? '+' : ''}${m.quantityDelta})`}
        />
      ),
    },
    {
      key: 'quantityAfter',
      header: 'Stock After',
      width: pixel(95),
      align: 'end',
      renderCell: (m) => <Text weight="semibold" hasTabularNumbers>{m.quantityAfter}</Text>,
    },
    {
      key: 'referenceId',
      header: 'Reference & Note',
      width: proportional(1.6, { minWidth: 200 }),
      renderCell: (m) => (
        <VStack gap={0.5}>
          <Text>{m.referenceType}: {m.referenceId}</Text>
          {m.note && <Text type="supporting">{m.note}</Text>}
          {m.actorUsername && <Text type="supporting">By {m.actorUsername}</Text>}
        </VStack>
      ),
    },
  ];

  return (
    <VStack gap={4}>
      <HStack hAlign="start" vAlign="center" wrap="wrap" gap={2}>
        <Selector
          label="Movement Type"
          isLabelHidden
          value={movementType}
          onChange={setMovementType}
          options={[
            { value: 'ALL', label: 'All Movements' },
            { value: 'Receipt', label: 'Receipt (PO)' },
            { value: 'Issue', label: 'Issue (Activation)' },
            { value: 'Return', label: 'Return (Restock)' },
            { value: 'ReplaceOut', label: 'Replace Out' },
          ]}
        />
      </HStack>

      <ApiErrorBanner title="Stock ledger error" error={error} onDismiss={() => setError(null)} />
      <ServerTruncationBanner shown={items.length} total={serverTotal} entityLabel="stock movements" />

      {loading && items.length === 0 ? (
        <Center padding={6}><Spinner size="lg" label="Loading stock movements..." /></Center>
      ) : (
        <>
          <Table<MovementRow>
            aria-label="Stock Movement Ledger"
            density="compact"
            dividers="rows"
            idKey="id"
            columns={columns}
            data={pagination.paginatedItems}
            rowIndexStart={pagination.rowIndexStart}
            rowCount={pagination.totalItems}
            emptyState={<EmptyState title="No stock movements yet" description="Receive a purchase order or activate a connection with equipment to record stock movements." icon={<Icon icon="info" />} isCompact />}
          />
          <TablePaginationFooter
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
            label="Stock movement pagination"
          />
        </>
      )}
    </VStack>
  );
}

export function EquipmentAssignmentsPanel({
  refreshTrigger,
  equipment,
  onMutated,
}: {
  refreshTrigger: number;
  equipment: EquipmentStockView[];
  onMutated: () => void;
}): JSX.Element {
  const toast = useToast();
  const [items, setItems] = useState<EquipmentAssignmentView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [accountSearch, setAccountSearch] = useState('');
  const [debouncedAccountSearch, setDebouncedAccountSearch] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedAccountSearch(accountSearch.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [accountSearch]);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const actionBusyRef = useRef(false);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  // Return dialog
  const [returningItem, setReturningItem] = useState<EquipmentAssignmentView | null>(null);
  const [returnRestock, setReturnRestock] = useState(true);
  const [returnNote, setReturnNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  // Replace dialog
  const [replacingItem, setReplacingItem] = useState<EquipmentAssignmentView | null>(null);
  const [newProductId, setNewProductId] = useState('');
  const [newSerialNumber, setNewSerialNumber] = useState('');
  const [replacementFee, setReplacementFee] = useState('0');
  const [restockOld, setRestockOld] = useState(false);
  const [replaceNote, setReplaceNote] = useState('');

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await getEquipmentAssignments({
        accountId: debouncedAccountSearch || undefined,
        status: statusFilter,
      });
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setItems(data);
      setServerTotal(getCollectionTotalCount(data));
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof ApiError ? err.message : 'Unable to load equipment assignments.');
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [debouncedAccountSearch, statusFilter]);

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

  async function handleReturnConfirm() {
    if (!returningItem || actionBusyRef.current || actionBusy) return;
    const target = returningItem;
    actionBusyRef.current = true;
    setActionBusy(true);
    setDialogError(null);
    try {
      await returnEquipmentAssignment(target.id, { restock: returnRestock, note: returnNote });
      if (!isMountedRef.current) return;
      toast({
        body: `Assignment #${target.id} marked Returned${returnRestock ? ' and restocked' : ''}.`,
      });
      setReturningItem(null);
      setReturnNote('');
      await load();
      if (isMountedRef.current) {
        onMutated();
      }
    } catch (err) {
      if (isMountedRef.current) {
        setDialogError(err instanceof ApiError ? err.message : 'Unable to return equipment.');
      }
    } finally {
      actionBusyRef.current = false;
      if (isMountedRef.current) {
        setActionBusy(false);
      }
    }
  }

  async function handleReplaceConfirm() {
    if (!replacingItem || actionBusyRef.current || actionBusy) return;
    const prodId = Number(newProductId);
    const fee = Number(replacementFee.trim() || '0');
    if (!Number.isInteger(prodId) || prodId <= 0) {
      setDialogError('Select a replacement equipment product.');
      return;
    }
    if (!Number.isFinite(fee) || fee < 0) {
      setDialogError('Replacement fee must be 0 or greater.');
      return;
    }
    const target = replacingItem;
    actionBusyRef.current = true;
    setActionBusy(true);
    setDialogError(null);
    try {
      await replaceEquipmentAssignment(target.id, {
        newProductId: prodId,
        newSerialNumber: newSerialNumber.trim() || null,
        replacementFee: fee,
        restockOld,
        note: replaceNote.trim() || null,
      });
      if (!isMountedRef.current) return;
      toast({
        body: `Issued replacement for ${target.accountId}${fee > 0 ? ` with $${fee.toFixed(2)} billing fee` : ''}.`,
      });
      setReplacingItem(null);
      setNewSerialNumber('');
      setReplaceNote('');
      await load();
      if (isMountedRef.current) {
        onMutated();
      }
    } catch (err) {
      if (isMountedRef.current) {
        setDialogError(err instanceof ApiError ? err.message : 'Unable to replace equipment.');
      }
    } finally {
      actionBusyRef.current = false;
      if (isMountedRef.current) {
        setActionBusy(false);
      }
    }
  }

  const rows = items as AssignmentRow[];
  const pagination = useClientPagination(rows, { resetKey: `${statusFilter}|${debouncedAccountSearch}` });

  const columns: TableColumn<AssignmentRow>[] = [
    {
      key: 'accountId',
      header: 'Account ID',
      width: pixel(205),
      renderCell: (a) => <CopyableId value={a.accountId} />,
    },
    {
      key: 'productName',
      header: 'Equipment / Serial',
      width: proportional(1.5, { minWidth: 180 }),
      renderCell: (a) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{a.productName} × {a.quantity}</Text>
          <Text type="supporting">{a.serialNumber ? `SN: ${a.serialNumber}` : 'No serial recorded'}</Text>
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(105),
      renderCell: (a) => (
        <Token
          size="sm"
          color={a.status === 'Assigned' ? 'green' : a.status === 'Returned' ? 'blue' : 'orange'}
          label={a.status}
        />
      ),
    },
    {
      key: 'assignedAt',
      header: 'Assigned / Returned',
      width: proportional(1.4, { minWidth: 190 }),
      renderCell: (a) => (
        <VStack gap={0.5}>
          <Text type="supporting">Assigned <Timestamp value={a.assignedAt} format="date" />{a.assignedByUsername ? ` by ${a.assignedByUsername}` : ''}</Text>
          {a.returnedAt && <Text type="supporting">Closed <Timestamp value={a.returnedAt} format="date" />{a.returnedByUsername ? ` by ${a.returnedByUsername}` : ''}</Text>}
          {a.note && <Text type="supporting">{a.note}</Text>}
        </VStack>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(150),
      align: 'end',
      renderCell: (a) => {
        if (a.status !== 'Assigned') {
          return <Text type="supporting">—</Text>;
        }
        const menuItems: DropdownMenuOption[] = [
          {
            id: 'replace',
            label: 'Replace',
            onClick: () => {
              const activeMatch = equipment.find((e) => e.active && e.id === a.productId);
              setReplacingItem(a);
              setNewProductId(activeMatch ? String(activeMatch.id) : '');
              setNewSerialNumber('');
              setReplacementFee(
                String(
                  activeMatch?.replacementPrice ??
                    equipment.find((e) => e.id === a.productId)?.replacementPrice ??
                    0,
                ),
              );
              setRestockOld(false);
              setReplaceNote('');
              setDialogError(null);
            },
          },
        ];
        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
            <Button
              size="sm"
              variant="secondary"
              label="Return"
              onClick={() => {
                setReturningItem(a);
                setReturnRestock(true);
                setReturnNote('');
                setDialogError(null);
              }}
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
      <HStack hAlign="start" vAlign="center" wrap="wrap" gap={2}>
        <TextInput
          type="search"
          label="Filter by Account ID"
          isLabelHidden
          placeholder="Search Account ID..."
          startIcon={<Icon icon="search" />}
          value={accountSearch}
          onChange={setAccountSearch}
          hasClear
          width={240}
        />
        <Selector
          label="Status"
          isLabelHidden
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: 'ALL', label: 'All Statuses' },
            { value: 'Assigned', label: 'Assigned' },
            { value: 'Returned', label: 'Returned' },
            { value: 'Replaced', label: 'Replaced' },
          ]}
        />
      </HStack>

      <ApiErrorBanner title="Equipment assignments error" error={error} onDismiss={() => setError(null)} />
      <ServerTruncationBanner shown={items.length} total={serverTotal} entityLabel="equipment assignments" />

      {loading && items.length === 0 ? (
        <Center padding={6}><Spinner size="lg" label="Loading equipment assignments..." /></Center>
      ) : (
        <>
          <Table<AssignmentRow>
            aria-label="Equipment Assignments Table"
            density="compact"
            dividers="rows"
            idKey="id"
            columns={columns}
            data={pagination.paginatedItems}
            rowIndexStart={pagination.rowIndexStart}
            rowCount={pagination.totalItems}
            emptyState={<EmptyState title="No equipment assignments" description="Activate a feasible order with an equipment product to track its assignment here." icon={<Icon icon="info" />} isCompact />}
          />
          <TablePaginationFooter
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
            label="Equipment assignments pagination"
          />
        </>
      )}

      <Dialog
        isOpen={!!returningItem}
        onOpenChange={(open) => { if (!open && !actionBusy) setReturningItem(null); }}
        purpose="form"
        width={460}
      >
        <Layout
          header={
            <DialogHeader
              title={returningItem ? `Return Equipment · ${returningItem.accountId}` : 'Return Equipment'}
              onOpenChange={(open) => { if (!open && !actionBusy) setReturningItem(null); }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={3}>
                <ApiErrorBanner title="Return failed" error={dialogError} onDismiss={() => setDialogError(null)} />
                <FormLayout>
                  <Selector
                    label="Restock Returned Unit"
                    value={returnRestock ? 'YES' : 'NO'}
                    onChange={(val) => setReturnRestock(val === 'YES')}
                    options={[
                      { value: 'YES', label: 'Yes — return unit to available stock' },
                      { value: 'NO', label: 'No — retire / write off unit' },
                    ]}
                  />
                  <TextArea label="Return Note" value={returnNote} onChange={setReturnNote} placeholder="Condition of returned hardware..." />
                </FormLayout>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button variant="secondary" label="Cancel" isDisabled={actionBusy} onClick={() => setReturningItem(null)} />
                <Button variant="primary" label="Confirm Return" isLoading={actionBusy} onClick={handleReturnConfirm} />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <Dialog
        isOpen={!!replacingItem}
        onOpenChange={(open) => { if (!open && !actionBusy) setReplacingItem(null); }}
        purpose="form"
        width={520}
      >
        <Layout
          header={
            <DialogHeader
              title={replacingItem ? `Replace Equipment · ${replacingItem.accountId}` : 'Replace Equipment'}
              onOpenChange={(open) => { if (!open && !actionBusy) setReplacingItem(null); }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={3}>
                <ApiErrorBanner title="Replacement failed" error={dialogError} onDismiss={() => setDialogError(null)} />
                <FormLayout>
                  <Selector
                    label="Replacement Product"
                    value={newProductId}
                    onChange={setNewProductId}
                    options={equipment.filter((e) => e.active).map((e) => ({
                      value: String(e.id),
                      label: `${e.name} (Stock: ${e.quantityInStock})`,
                    }))}
                  />
                  <TextInput
                    label="New Serial Number (optional)"
                    value={newSerialNumber}
                    onChange={setNewSerialNumber}
                    placeholder="e.g. SN-ONT-2026-0099"
                  />
                  <TextInput
                    label="Replacement Fee ($ — added to next bill if > 0)"
                    value={replacementFee}
                    onChange={setReplacementFee}
                    inputMode="decimal"
                  />
                  <Selector
                    label="Old Unit Disposition"
                    value={restockOld ? 'RESTOCK' : 'RETIRE'}
                    onChange={(val) => setRestockOld(val === 'RESTOCK')}
                    options={[
                      { value: 'RETIRE', label: 'Do not restock (damaged/retired)' },
                      { value: 'RESTOCK', label: 'Restock old unit back to inventory' },
                    ]}
                  />
                  <TextArea label="Replacement Note" value={replaceNote} onChange={setReplaceNote} placeholder="Reason for hardware replacement..." />
                </FormLayout>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button variant="secondary" label="Cancel" isDisabled={actionBusy} onClick={() => setReplacingItem(null)} />
                <Button variant="primary" label="Confirm Replacement" isLoading={actionBusy} onClick={handleReplaceConfirm} />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </VStack>
  );
}
