import { sql } from 'drizzle-orm';
import { db } from './context.js';

class ScheduleValidationError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'ScheduleValidationError';
  }
  code;
  status;
}
const toRows = (result) => {
  if (Array.isArray(result)) {
    const first = result[0];
    if (Array.isArray(first)) return first;
    return result;
  }
  const withRows = result;
  return Array.isArray(withRows.rows) ? withRows.rows : [];
};
const toIsoDateFromSqlValue = (value) => {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  if (!text) {
    return '';
  }
  return text.slice(0, 10);
};
const parseBreakDays = (breakDays) => {
  if (!breakDays) return new Set();
  const result = new Set();
  breakDays
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean)
    .forEach((token) => {
      const day = Number(token);
      if (Number.isInteger(day) && day >= 0 && day <= 6) {
        result.add(day);
      }
    });
  return result;
};
const isValidYyyyMmDd = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const parseYyyyMmDdToUtcDate = (value) => {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new ScheduleValidationError('INVALID_DATE_FORMAT', 'startDate/endDate must be YYYY-MM-DD format.');
  }
  return date;
};
const buildDateRange = (startDate, endDate) => {
  if (!isValidYyyyMmDd(startDate) || !isValidYyyyMmDd(endDate)) {
    throw new ScheduleValidationError('INVALID_DATE_FORMAT', 'startDate/endDate must be YYYY-MM-DD format.');
  }
  const start = parseYyyyMmDdToUtcDate(startDate);
  const end = parseYyyyMmDdToUtcDate(endDate);
  if (start.getTime() > end.getTime()) {
    throw new ScheduleValidationError('INVALID_DATE_RANGE', 'startDate must be before or equal to endDate.');
  }
  const dates = [];
  const cursor = new Date(start);
  while (cursor.getTime() <= end.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
};
const getWeekday = (isoDate) => parseYyyyMmDdToUtcDate(isoDate).getUTCDay();
const fetchEmployees = async () => {
  const result = await db.execute(sql`
    select id, name, role, break_days
    from dandorak_employee
    order by id asc
  `);
  return toRows(result).map((row) => ({
    id: Number(row.id ?? 0),
    name: String(row.name ?? ''),
    role: Number(row.role ?? 0),
    breakDays: row.break_days === null || row.break_days === void 0 ? null : String(row.break_days)
  }));
};
const fetchSchedules = async (startDate, endDate) => {
  const result = await db.execute(sql`
    select employee_id, date, role
    from dandorak_schedule
    where date >= ${startDate}
      and date <= ${endDate}
  `);
  return toRows(result).map((row) => ({
    employeeId: Number(row.employee_id ?? 0),
    date: toIsoDateFromSqlValue(row.date),
    role: Number(row.role ?? 0)
  }));
};
const fetchEmployeeSchedulesInRange = async (startDate, endDate) => {
  const dates = buildDateRange(startDate, endDate);
  const [employees, schedules] = await Promise.all([fetchEmployees(), fetchSchedules(startDate, endDate)]);
  const scheduleByEmployeeDate = new Map();
  schedules.forEach((row) => {
    if (!row.date) return;
    scheduleByEmployeeDate.set(`${row.employeeId}|${row.date}`, row.role);
  });
  return employees.map((employee) => {
    const breakDays = parseBreakDays(employee.breakDays);
    const roles = {};
    dates.forEach((date) => {
      const key = `${employee.id}|${date}`;
      const explicitRole = scheduleByEmployeeDate.get(key);
      if (explicitRole !== void 0) {
        roles[date] = explicitRole;
        return;
      }
      const weekday = getWeekday(date);
      if (breakDays.has(weekday)) {
        roles[date] = 1;
        return;
      }
      roles[date] = employee.role;
    });
    return {
      employee_id: employee.id,
      name: employee.name,
      roles
    };
  });
};

export { ScheduleValidationError, fetchEmployeeSchedulesInRange };
