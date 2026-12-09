function computeStatus(totalQuantity, returnedQuantity) {
  if (returnedQuantity <= 0) return 'NOT_RETURNED';
  if (returnedQuantity >= totalQuantity) return 'FULLY_RETURNED';
  return 'PARTIALLY_RETURNED';
}

function calendarParts(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return {
      year: value.getUTCFullYear(),
      month: value.getUTCMonth(),
      day: value.getUTCDate()
    };
  }

  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    throw new Error('Invalid purchase date.');
  }

  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3])
  };
}

function formatCalendarDate(value) {
  const parts = calendarParts(value);
  return new Date(Date.UTC(parts.year, parts.month, parts.day)).toISOString().slice(0, 10);
}

function addCalendarDays(value, days) {
  const parts = calendarParts(value);
  return new Date(Date.UTC(parts.year, parts.month, parts.day + days)).toISOString().slice(0, 10);
}

function daysElapsed(purchaseDate) {
  const parts = calendarParts(purchaseDate);
  const purchasedUtc = Date.UTC(parts.year, parts.month, parts.day);
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.floor((todayUtc - purchasedUtc) / (1000 * 60 * 60 * 24));
}

function describePurchase(row) {
  const totalQuantity = Number(row.total_quantity);
  const returnedQuantity = Number(row.returned_quantity);
  const remainingQuantity = totalQuantity - returnedQuantity;
  const allowedDays = Number(row.allowed_return_days);
  const elapsed = daysElapsed(row.purchase_date);
  const expiryDate = addCalendarDays(row.purchase_date, allowedDays);

  let eligible = true;
  let reason = `Eligible for up to ${remainingQuantity} item(s).`;

  if (allowedDays === 0) {
    eligible = false;
    reason = 'Non-returnable item (0-day return policy).';
  } else if (elapsed > allowedDays) {
    eligible = false;
    reason = `Return period expired on ${expiryDate} (Purchased ${elapsed} days ago; product allows ${allowedDays} days).`;
  } else if (remainingQuantity <= 0) {
    eligible = false;
    reason = 'Already fully returned (0 items remaining).';
  }

  return {
    purchase_id: row.purchase_id,
    product_name: row.product_name,
    unit_price: Number(row.unit_price),
    total_quantity: totalQuantity,
    returned_quantity: returnedQuantity,
    remaining_quantity: remainingQuantity,
    purchase_date: formatCalendarDate(row.purchase_date),
    registered_by: row.registered_by,
    created_at: row.created_at,
    status: computeStatus(totalQuantity, returnedQuantity),
    days_elapsed: elapsed,
    allowed_return_days: allowedDays,
    expiry_date: expiryDate,
    eligible,
    eligibility_reason: reason
  };
}

module.exports = {
  computeStatus,
  daysElapsed,
  addCalendarDays,
  formatCalendarDate,
  describePurchase
};
