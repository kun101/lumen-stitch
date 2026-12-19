import { sortProducts } from './search.js';

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const priceFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const shortDateFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const longDateFormatter = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

function parseDate(input) {
  if (input instanceof Date) return input;
  if (typeof input === 'string') {
    const match = DATE_ONLY_RE.exec(input);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(input);
}

export function formatPrice(value) {
  return priceFormatter.format(value);
}

export function shortDate(date) {
  return shortDateFormatter.format(parseDate(date));
}

function addMonths(date, n) {
  const targetMonth = date.getMonth() + n;
  const year = date.getFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const maxDay = new Date(year, month + 1, 0).getDate();
  return new Date(
    year,
    month,
    Math.min(date.getDate(), maxDay),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  );
}

function monthDiff(earlier, later) {
  let whole = (later.getFullYear() - earlier.getFullYear()) * 12 + (later.getMonth() - earlier.getMonth());
  let anchor = addMonths(earlier, whole).getTime();
  if (anchor > later.getTime()) {
    whole -= 1;
    anchor = addMonths(earlier, whole).getTime();
  }
  const remainingDays = (later.getTime() - anchor) / 86_400_000;
  return whole + (remainingDays * 4800) / 146_097;
}

export function timeAgo(date, now = Date.now()) {
  const target = parseDate(date);
  const nowDate = now instanceof Date ? now : new Date(now);
  const diffMs = nowDate.getTime() - target.getTime();
  const isFuture = diffMs < 0;
  const absMs = Math.abs(diffMs);
  const seconds = Math.round(absMs / 1000);
  const minutes = Math.round(absMs / 60_000);
  const hours = Math.round(absMs / 3_600_000);
  const days = Math.round(absMs / 86_400_000);
  const exactMonths = isFuture ? monthDiff(nowDate, target) : monthDiff(target, nowDate);
  const months = Math.round(exactMonths);
  const years = Math.round(exactMonths / 12);

  let label;
  if (seconds < 45) label = 'a few seconds';
  else if (minutes <= 1) label = 'a minute';
  else if (minutes < 45) label = `${minutes} minutes`;
  else if (hours <= 1) label = 'an hour';
  else if (hours < 22) label = `${hours} hours`;
  else if (days <= 1) label = 'a day';
  else if (days < 26) label = `${days} days`;
  else if (months <= 1) label = 'a month';
  else if (months < 11) label = `${months} months`;
  else if (years <= 1) label = 'a year';
  else label = `${years} years`;

  return isFuture ? `in ${label}` : `${label} ago`;
}

export function longDate(date) {
  return longDateFormatter.format(parseDate(date));
}

export const SIZE_LABELS = {
  A4: '21 × 29.7 cm',
  A3: '29.7 × 42 cm',
  A2: '42 × 59.4 cm',
};

export const CATEGORY_LABELS = {
  abstract: 'Abstract',
  geometric: 'Geometric',
  landscape: 'Landscape',
};

const newArrivalIdsCache = new WeakMap();

function getNewArrivalIds(products) {
  let ids = newArrivalIdsCache.get(products);
  if (!ids) {
    ids = new Set(sortProducts(products, 'newest').slice(0, 6).map((p) => p.id));
    newArrivalIdsCache.set(products, ids);
  }
  return ids;
}

// The six most recently added prints get a "New" badge.
export function isNewArrival(product, products) {
  if (!product || !Array.isArray(products) || products.length === 0) return false;
  return getNewArrivalIds(products).has(product.id);
}
