import { Request } from 'express';
import { db } from '../db/knex';
import { PERMISSIONS as P } from '../config/permissions';
import { formatAssetRow, getAlertThresholds } from './asset.service';
import { todayIso } from '../utils/date';

export async function getDashboardData(req: Request) {
  const perms = new Set(req.user?.permissions ?? []);
  const thresholds = await getAlertThresholds();
  const today = todayIso();
  const showPrice = perms.has(P.ASSET_PRICE_READ);
  const showRepairCost = perms.has(P.REPAIR_COST_READ);
  const readAllAssets = perms.has(P.ASSET_READ);

  // Employee self-service dashboard
  if (!readAllAssets) {
    const empId = req.user?.employeeId;
    if (!empId) {
      return {
        mode: 'employee',
        thresholds,
        myAssets: [],
        counts: { myAssets: 0, pendingBorrows: 0, activeBorrows: 0, pendingRequisitions: 0, openRepairs: 0 },
        myRepairs: [],
      };
    }

    const [myAssetRows, borrowCounts, reqCount, myRepairs] = await Promise.all([
      db('assets as a')
        .join('asset_categories as c', 'c.id', 'a.category_id')
        .leftJoin('locations as l', 'l.id', 'a.location_id')
        .where('a.current_employee_id', empId)
        .orderBy('a.asset_code')
        .select(
          'a.id',
          'a.asset_code as assetCode',
          'a.name',
          'a.category_id as categoryId',
          'c.code as categoryCode',
          'c.name as categoryName',
          'a.brand',
          'a.model',
          'a.serial_number as serialNumber',
          'a.purchase_date as purchaseDate',
          'a.warranty_start_date as warrantyStartDate',
          'a.warranty_end_date as warrantyEndDate',
          'a.useful_life_months as usefulLifeMonths',
          'l.name as locationName',
          'a.current_employee_id as currentEmployeeId',
          'a.status'
        ),
      db('borrow_requests')
        .where({ employee_id: empId })
        .select(
          db.raw("SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending"),
          db.raw("SUM(CASE WHEN status = 'handed_over' THEN 1 ELSE 0 END) as active")
        )
        .first(),
      db('requisition_requests').where({ employee_id: empId, status: 'pending' }).count({ c: '*' }).first(),
      db('repair_requests as r')
        .join('assets as a', 'a.id', 'r.asset_id')
        .where('r.reported_by_employee_id', empId)
        .orderBy('r.id', 'desc')
        .limit(5)
        .select('r.id', 'r.repair_no as repairNo', 'a.asset_code as assetCode', 'a.name as assetName', 'r.symptom', 'r.status', 'r.reported_at as reportedAt'),
    ]);

    const openRepairsCount = await db('repair_requests')
      .where({ reported_by_employee_id: empId })
      .whereIn('status', ['pending_review', 'in_progress', 'sent_external'])
      .count({ c: '*' })
      .first();

    return {
      mode: 'employee',
      thresholds,
      counts: {
        myAssets: myAssetRows.length,
        pendingBorrows: Number(borrowCounts?.pending ?? 0),
        activeBorrows: Number(borrowCounts?.active ?? 0),
        pendingRequisitions: Number(reqCount?.c ?? 0),
        openRepairs: Number(openRepairsCount?.c ?? 0),
      },
      myAssets: myAssetRows.map((r: any) => formatAssetRow(r, false, thresholds)),
      myRepairs,
    };
  }

  // Enterprise overview dashboard (Admin, IT Support, Finance, Purchasing)
  const [statusRows, categoryRows, nearWarranty, nearEol] = await Promise.all([
    db('assets').groupBy('status').select('status', db.raw('COUNT(*) as count')),
    db('asset_categories as c')
      .leftJoin('assets as a', 'a.category_id', 'c.id')
      .groupBy('c.id', 'c.code', 'c.name')
      .orderBy('c.code')
      .select(
        'c.id',
        'c.code',
        'c.name',
        db.raw('COUNT(a.id) as count'),
        ...(showPrice ? [db.raw('COALESCE(SUM(a.purchase_price), 0) as totalValue')] : [])
      ),
    db('assets as a')
      .join('asset_categories as c', 'c.id', 'a.category_id')
      .whereNot('a.status', 'retired')
      .whereNotNull('a.warranty_end_date')
      .whereRaw('a.warranty_end_date BETWEEN ? AND DATE_ADD(?, INTERVAL ? DAY)', [today, today, thresholds.warrantyDays])
      .orderBy('a.warranty_end_date', 'asc')
      .limit(8)
      .select('a.id', 'a.asset_code as assetCode', 'a.name', 'c.name as categoryName', 'a.warranty_end_date as warrantyEndDate', 'a.status'),
    db('assets as a')
      .join('asset_categories as c', 'c.id', 'a.category_id')
      .whereNot('a.status', 'retired')
      .where((b) =>
        b
          .where((q) =>
            q
              .whereNotNull('a.purchase_date')
              .whereNotNull('a.useful_life_months')
              .whereRaw(
                'DATE_ADD(a.purchase_date, INTERVAL a.useful_life_months MONTH) <= DATE_ADD(?, INTERVAL ? DAY)',
                [today, thresholds.eolDays]
              )
          )
          .orWhereExists(function () {
            this.select(db.raw('1')).from('repair_requests as rr').whereRaw('rr.asset_id = a.id').where('rr.status', 'unrepairable');
          })
      )
      .orderBy('a.purchase_date', 'asc')
      .limit(8)
      .select(
        'a.id',
        'a.asset_code as assetCode',
        'a.name',
        'c.name as categoryName',
        'a.purchase_date as purchaseDate',
        'a.useful_life_months as usefulLifeMonths',
        'a.status',
        db.raw('DATE_ADD(a.purchase_date, INTERVAL a.useful_life_months MONTH) as endOfLifeDate'),
        db.raw('EXISTS(SELECT 1 FROM repair_requests rr WHERE rr.asset_id = a.id AND rr.status = ?) as isUnrepairable', ['unrepairable'])
      ),
  ]);

  const statusMap: Record<string, number> = {};
  let totalAssets = 0;
  for (const s of statusRows) {
    const n = Number(s.count);
    statusMap[s.status] = n;
    totalAssets += n;
  }

  let pendingBorrows = 0;
  let pendingRequisitions = 0;
  if (perms.has(P.BORROW_READ_ALL)) {
    const r = await db('borrow_requests').where({ status: 'pending' }).count({ c: '*' }).first();
    pendingBorrows = Number(r?.c ?? 0);
  }
  if (perms.has(P.REQUISITION_READ_ALL)) {
    const r = await db('requisition_requests').where({ status: 'pending' }).count({ c: '*' }).first();
    pendingRequisitions = Number(r?.c ?? 0);
  }

  let recentRepairs: any[] = [];
  let openRepairsCount = 0;
  if (perms.has(P.REPAIR_READ_ALL)) {
    const [cnt, list] = await Promise.all([
      db('repair_requests').whereIn('status', ['pending_review', 'in_progress', 'sent_external']).count({ c: '*' }).first(),
      db('repair_requests as r')
        .join('assets as a', 'a.id', 'r.asset_id')
        .join('employees as e', 'e.id', 'r.reported_by_employee_id')
        .orderBy('r.id', 'desc')
        .limit(8)
        .select(
          'r.id',
          'r.repair_no as repairNo',
          'r.asset_id as assetId',
          'a.asset_code as assetCode',
          'a.name as assetName',
          db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as reportedByName"),
          'r.symptom',
          'r.status',
          'r.repair_type as repairType',
          'r.cost',
          'r.reported_at as reportedAt'
        ),
    ]);
    openRepairsCount = Number(cnt?.c ?? 0);
    recentRepairs = list.map((r: any) => {
      const o = { ...r };
      if (showRepairCost) o.cost = r.cost != null ? Number(r.cost) : null;
      else delete o.cost;
      return o;
    });
  }

  let consumables: any = null;
  if (perms.has(P.CONSUMABLE_READ)) {
    const [tot, low] = await Promise.all([
      db('consumables').where({ is_active: true }).select(db.raw('COUNT(*) as itemCount'), db.raw('COALESCE(SUM(quantity_on_hand), 0) as totalUnits')).first(),
      db('consumables')
        .where({ is_active: true })
        .whereRaw('quantity_on_hand <= reorder_level')
        .orderBy('quantity_on_hand', 'asc')
        .limit(8)
        .select('id', 'code', 'name', 'unit', 'quantity_on_hand as quantityOnHand', 'reorder_level as reorderLevel'),
    ]);
    consumables = {
      itemCount: Number(tot?.itemCount ?? 0),
      totalUnits: Number(tot?.totalUnits ?? 0),
      lowStockItems: low,
    };
  }

  let finance: any = null;
  if (showPrice || showRepairCost) {
    const [valRow, repCostRow] = await Promise.all([
      showPrice
        ? db('assets')
            .select(
              db.raw('COALESCE(SUM(purchase_price), 0) as totalPurchaseValue'),
              db.raw("COALESCE(SUM(CASE WHEN status <> 'retired' THEN purchase_price ELSE 0 END), 0) as activePurchaseValue")
            )
            .first()
        : Promise.resolve(null),
      showRepairCost
        ? db('repair_requests').select(db.raw('COALESCE(SUM(cost), 0) as totalRepairCost')).first()
        : Promise.resolve(null),
    ]);
    finance = {
      ...(showPrice
        ? {
            totalPurchaseValue: Number(valRow?.totalPurchaseValue ?? 0),
            activePurchaseValue: Number(valRow?.activePurchaseValue ?? 0),
          }
        : {}),
      ...(showRepairCost ? { totalRepairCost: Number(repCostRow?.totalRepairCost ?? 0) } : {}),
    };
  }

  return {
    mode: 'enterprise',
    thresholds,
    summary: {
      totalAssets,
      available: statusMap.available ?? 0,
      inUse: (statusMap.in_use ?? 0) + (statusMap.borrowed ?? 0),
      inUsePermanent: statusMap.in_use ?? 0,
      borrowed: statusMap.borrowed ?? 0,
      repairing: statusMap.repairing ?? 0,
      retired: statusMap.retired ?? 0,
      lost: statusMap.lost ?? 0,
      pendingApprovals: pendingBorrows + pendingRequisitions,
      pendingBorrows,
      pendingRequisitions,
      openRepairs: openRepairsCount,
    },
    byCategory: categoryRows.map((c: any) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      count: Number(c.count),
      ...(showPrice ? { totalValue: Number(c.totalValue) } : {}),
    })),
    byStatus: Object.entries(statusMap).map(([status, count]) => ({ status, count })),
    nearWarranty,
    nearEol: nearEol.map((r: any) => ({ ...r, isUnrepairable: !!r.isUnrepairable })),
    recentRepairs,
    consumables,
    finance,
  };
}

