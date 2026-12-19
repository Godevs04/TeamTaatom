export const EMPTY_MAINTENANCE_SCHEDULE = {
  reason: '',
  startDate: '',
  startTime: '',
  endDate: '',
  endTime: '',
}

export function todayInputValue() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

function parseLocalDateTime(dateValue, timeValue) {
  if (!dateValue || !timeValue) return null
  const date = new Date(`${dateValue}T${timeValue}`)
  return Number.isNaN(date.getTime()) ? null : date
}

export function getMaintenanceDurationMinutes(schedule) {
  const start = parseLocalDateTime(schedule.startDate, schedule.startTime)
  const end = parseLocalDateTime(schedule.endDate, schedule.endTime)
  if (!start || !end || end <= start) return 0
  return Math.round((end.getTime() - start.getTime()) / 60000)
}

export function formatMaintenanceDuration(minutes) {
  const total = Number(minutes)
  if (!Number.isFinite(total) || total <= 0) return ''
  const days = Math.floor(total / 1440)
  const hours = Math.floor((total % 1440) / 60)
  const mins = total % 60
  const parts = []
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`)
  if (hours) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`)
  if (mins || parts.length === 0) parts.push(`${mins} minute${mins === 1 ? '' : 's'}`)
  return parts.join(' ')
}

export function formatMaintenanceDate(value) {
  if (!value) return ''
  const raw = String(value)
  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : value instanceof Date
      ? value
      : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const year = dateOnly ? date.getFullYear() : date.getUTCFullYear()
  const month = dateOnly ? date.getMonth() : date.getUTCMonth()
  const day = dateOnly ? date.getDate() : date.getUTCDate()
  return new Date(year, month, day).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export function validateMaintenanceSchedule(schedule) {
  if (!schedule.reason?.trim()) return 'Enter the reason for maintenance'
  if (!schedule.startDate || !schedule.startTime) return 'Enter the start date and start time'
  if (!schedule.endDate || !schedule.endTime) return 'Enter the end date and end time'
  const minutes = getMaintenanceDurationMinutes(schedule)
  if (!minutes) return 'End date and time must be after the start'
  if (minutes > 30 * 24 * 60) return 'Maintenance cannot exceed 30 days'
  return ''
}

export function toMaintenancePayload(schedule) {
  return {
    reason: schedule.reason.trim(),
    startDate: schedule.startDate,
    startTime: schedule.startTime,
    endDate: schedule.endDate,
    endTime: schedule.endTime,
    scheduledDate: schedule.startDate,
    scheduledTime: schedule.startTime,
  }
}

export function getDowntimeWindow(downtime) {
  const startDate = downtime.startDateLabel || formatMaintenanceDate(downtime.scheduledDate)
  const startTime = downtime.startTimeLabel || downtime.scheduledTime || ''
  let endDate = downtime.endDateLabel || formatMaintenanceDate(downtime.endDate)
  let endTime = downtime.endTimeLabel || downtime.endTime || ''

  if ((!endDate || !endTime) && downtime.scheduledDate && downtime.scheduledTime && downtime.duration) {
    const parsed = new Date(downtime.scheduledDate)
    const [hours, minutes] = String(downtime.scheduledTime).split(':').map(Number)
    if (!Number.isNaN(parsed.getTime()) && Number.isFinite(hours) && Number.isFinite(minutes)) {
      const start = new Date(
        parsed.getUTCFullYear(),
        parsed.getUTCMonth(),
        parsed.getUTCDate(),
        hours,
        minutes,
        0,
        0
      )
      const end = new Date(start.getTime() + Number(downtime.duration) * 60000)
      endDate = formatMaintenanceDate(end)
      endTime = `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`
    }
  }

  return {
    startDate,
    startTime,
    endDate,
    endTime,
    durationLabel: formatMaintenanceDuration(downtime.duration),
  }
}
