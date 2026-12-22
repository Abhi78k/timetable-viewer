// Reads theory_schedule.csv and lab_schedule.csv and builds everything the pages show.
export const DAY_ORDER = ['monday', 'tuesday', 'wed', 'thur', 'fri', 'saturday'];

const DAY_ALIASES = {
    mon: 'monday', tue: 'tuesday', wednesday: 'wed', thu: 'thur', thursday: 'thur',
    friday: 'fri', sat: 'saturday',
};
const NUMBER_FIELDS = ['semester', 'group_index', 'capacity', 'student_count', 'total_students', 'slot_index', 'session_number'];
// Semesters left out of every page. The rows stay in the CSV files; to show them
// again, comment out the number below.
const HIDDEN_SEMESTERS = [
    2,
];
const FILES = [
    { name: 'theory_schedule.csv', type: 'theory', required: ['day', 'time_slot', 'course_code', 'room_number'] },
    { name: 'lab_schedule.csv', type: 'lab', required: ['day', 'time_range', 'course_code', 'room_number'] },
];

// Handles quoted fields, doubled quotes, commas and line breaks inside quotes.
export function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    text = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i += 1) {
        const char = text[i];
        if (quoted) {
            if (char !== '"') field += char;
            else if (text[i + 1] === '"') { field += '"'; i += 1; }
            else quoted = false;
        } else if (char === '"') {
            quoted = true;
        } else if (char === ',') {
            row.push(field); field = '';
        } else if (char === '\n') {
            row.push(field); rows.push(row); row = []; field = '';
        } else if (char !== '\r') {
            field += char;
        }
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows.filter((cells) => cells.some((cell) => cell.trim()));
}

export function toEntries(text, { name, type, required }) {
    const [header = [], ...rows] = parseCsv(text);
    const columns = header.map((column) => column.trim());
    const missing = required.filter((column) => !columns.includes(column));
    if (missing.length) throw new Error(`${name} is missing column(s): ${missing.join(', ')}`);

    const entries = rows.map((cells) => {
        const entry = {};
        columns.forEach((column, index) => {
            // Values go into page HTML, so swap out the characters that could form markup.
            entry[column] = (cells[index] ?? '').trim().replace(/</g, '‹').replace(/>/g, '›').replace(/"/g, '”');
        });
        NUMBER_FIELDS.forEach((key) => {
            if (entry[key] && !Number.isNaN(Number(entry[key]))) entry[key] = Number(entry[key]);
        });
        const day = (entry.day || '').toLowerCase();
        entry.day = DAY_ALIASES[day] || day;
        entry.is_batched = /^true$/i.test(entry.is_batched || '');
        entry.schedule_type = (entry.schedule_type || type).toLowerCase();
        return entry;
    });
    return entries.filter((entry) => !HIDDEN_SEMESTERS.includes(entry.semester));
}

let schedulePromise;

export function getSchedule() {
    schedulePromise ||= Promise.all(FILES.map(async (file) => {
        const response = await fetch(file.name, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`Could not load ${file.name} (${response.status})`);
        return toEntries(await response.text(), file);
    })).then(([theory, lab]) => ({ theory_entries: theory, lab_entries: lab }));
    return schedulePromise;
}

const timeLabel = (entry) => entry.time_slot || entry.time_range || entry.session_name || 'Unscheduled';

// Times are on a 12-hour clock without AM/PM: 1 to 7 means afternoon.
export function timeToMinutes(label) {
    const match = /^\s*(\d{1,2}):(\d{2})/.exec(label || '');
    if (!match) return 9999;
    const hour = Number(match[1]);
    return (hour >= 1 && hour <= 7 ? hour + 12 : hour) * 60 + Number(match[2]);
}

const dayIndex = (day) => (DAY_ORDER.includes(day) ? DAY_ORDER.indexOf(day) : DAY_ORDER.length);

export function buildRooms({ theory_entries: theory, lab_entries: lab }) {
    const rooms = new Map();
    const unassigned = [];
    [...lab, ...theory].forEach((entry) => {
        const session = {
            ...entry,
            time_label: timeLabel(entry),
            session_kind: entry.session_type,
        };
        if (!entry.room_number && !entry.room_id) { unassigned.push(session); return; }
        const number = entry.room_number || 'TBD';
        const block = entry.block || 'Unknown Block';
        const key = `${block}|${number}`;
        if (!rooms.has(key)) {
            rooms.set(key, { room_id: entry.room_id || '', room_number: number, block, capacity: entry.capacity, types: new Set(), sessions: [] });
        }
        const room = rooms.get(key);
        room.capacity ||= entry.capacity;
        room.types.add(entry.schedule_type);
        room.sessions.push(session);
    });

    const list = [...rooms.values()].map(({ types, ...room }) => {
        const days = new Set(room.sessions.map((s) => s.day).filter(Boolean)).size;
        room.sessions.sort((a, b) => dayIndex(a.day) - dayIndex(b.day) || timeToMinutes(a.time_label) - timeToMinutes(b.time_label));
        return {
            ...room,
            room_type: types.size === 1 ? [...types][0] : 'mixed',
            session_count: room.sessions.length,
            // Rough signal, assuming about 10 usable slots per day.
            utilization: Math.round(Math.min(room.sessions.length / (Math.max(days, 1) * 10) * 100, 100) * 10) / 10,
        };
    });
    list.sort((a, b) => a.block.localeCompare(b.block) || a.room_number.localeCompare(b.room_number));
    return { rooms: list, unassigned, day_order: DAY_ORDER };
}

function countBy(entries, keyOf) {
    const counts = new Map();
    entries.forEach((entry) => {
        const key = keyOf(entry);
        if (key) counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
}

const ranked = (counts) => [...counts].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);

export function buildMetrics({ theory_entries: theory, lab_entries: lab }) {
    const all = [...lab, ...theory];
    const unique = (keyOf) => countBy(all, keyOf).size;
    const days = countBy(all, (e) => e.day);
    const slots = ranked(countBy(all, timeLabel));
    return {
        totals: {
            sessions: all.length,
            theory: theory.length,
            labs: lab.length,
            departments: unique((e) => e.department),
            teachers: unique((e) => e.teacher_id || e.teacher_name),
            rooms_used: unique((e) => (e.room_number || e.room_id) && `${e.block}|${e.room_number || e.room_id}`),
        },
        day_distribution: DAY_ORDER.map((day) => ({ label: day, value: days.get(day) || 0 })),
        department_load: ranked(countBy(all, (e) => e.department)),
        slot_distribution: slots,
        highlights: { busiest_day: ranked(days)[0], peak_slot: slots[0] },
    };
}
