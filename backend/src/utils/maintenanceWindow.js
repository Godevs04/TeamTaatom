const MAX_DURATION_MINUTES = 30 * 24 * 60;

function parseDateParts(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return {
      year: value.getUTCFullYear(),
      month: value.getUTCMonth() + 1,
      day: value.getUTCDate(),
    };
  }

  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function parseClock(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function toDateInput(parts) {
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function toTimeInput(clock) {
  return `${pad(clock.hours)}:${pad(clock.minutes)}`;
}

function localDateTime(dateValue, timeValue) {
  const parts = parseDateParts(dateValue);
  const clock = parseClock(timeValue);
  if (!parts || !clock) return null;
  const date = new Date(parts.year, parts.month - 1, parts.day, clock.hours, clock.minutes, 0, 0);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function calendarDate(dateValue) {
  const parts = parseDateParts(dateValue);
  if (!parts) return null;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
}

function formatDisplayDate(dateValue) {
  const parts = parseDateParts(dateValue);
  if (!parts) return '';
  return new Date(parts.year, parts.month - 1, parts.day).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatDisplayTime(timeValue) {
  const clock = parseClock(timeValue);
  return clock ? toTimeInput(clock) : '';
}

function formatDuration(duration) {
  const total = Number(duration);
  if (!Number.isFinite(total) || total <= 0) return '';
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  const parts = [];
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`);
  if (hours) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`);
  if (minutes || parts.length === 0) {
    parts.push(`${minutes} minute${minutes === 1 ? '' : 's'}`);
  }
  return parts.join(' ');
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

function resolveMaintenanceWindow(body = {}) {
  const startDate = body.startDate || body.scheduledDate;
  const startTime = body.startTime || body.scheduledTime;
  const start = localDateTime(startDate, startTime);

  if (!start) {
    return { error: 'Start date and start time are required' };
  }

  let end = null;
  if (body.endDate && body.endTime) {
    end = localDateTime(body.endDate, body.endTime);
    if (!end) {
      return { error: 'End date and end time are required' };
    }
  } else if (Number.isFinite(Number(body.duration)) && Number(body.duration) > 0) {
    end = addMinutes(start, Number(body.duration));
  } else {
    return { error: 'End date and end time are required' };
  }

  if (end.getTime() <= start.getTime()) {
    return { error: 'End date and time must be after the start' };
  }

  const duration = Math.round((end.getTime() - start.getTime()) / 60000);
  if (duration < 1) {
    return { error: 'Maintenance must last at least 1 minute' };
  }
  if (duration > MAX_DURATION_MINUTES) {
    return { error: 'Maintenance cannot exceed 30 days' };
  }

  const startParts = parseDateParts(startDate);
  const endParts = {
    year: end.getFullYear(),
    month: end.getMonth() + 1,
    day: end.getDate(),
  };

  return {
    scheduledDate: calendarDate(startDate),
    scheduledTime: formatDisplayTime(startTime),
    endDate: calendarDate(toDateInput(endParts)),
    endTime: toTimeInput({ hours: end.getHours(), minutes: end.getMinutes() }),
    duration,
    startDateLabel: formatDisplayDate(startDate),
    startTimeLabel: formatDisplayTime(startTime),
    endDateLabel: formatDisplayDate(toDateInput(endParts)),
    endTimeLabel: toTimeInput({ hours: end.getHours(), minutes: end.getMinutes() }),
    startDateInput: toDateInput(startParts),
  };
}

function presentDowntime(doc) {
  const downtime = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const window = resolveMaintenanceWindow({
    scheduledDate: downtime.scheduledDate,
    scheduledTime: downtime.scheduledTime,
    endDate: downtime.endDate,
    endTime: downtime.endTime,
    duration: downtime.duration,
  });

  if (window.error) return downtime;

  return {
    ...downtime,
    endDate: downtime.endDate || window.endDate,
    endTime: downtime.endTime || window.endTime,
    duration: downtime.duration || window.duration,
    startDateLabel: window.startDateLabel,
    startTimeLabel: window.startTimeLabel,
    endDateLabel: window.endDateLabel,
    endTimeLabel: window.endTimeLabel,
  };
}

module.exports = {
  MAX_DURATION_MINUTES,
  resolveMaintenanceWindow,
  presentDowntime,
  formatDisplayDate,
  formatDisplayTime,
  formatDuration,
};
