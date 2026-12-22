// Clean RFC-4180 CSV parser supporting Excel, Google Sheets, and Supabase CSV exports
export function parseCSVText(text) {
  const rows = [];
  let current = '';
  let inQuotes = false;
  let row = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current.trim());
      current = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(current.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      current = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(current.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }

  if (current !== '' || row.length > 0) {
    row.push(current.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));

  const pick = (obj, keys, fallback = '') => {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== '') return obj[k];
    }
    return fallback;
  };

  return rows.slice(1).map((cols, idx) => {
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = cols[i] ?? '';
    });

    const usn = pick(obj, ['usn', 'universityseatnumber', 'rollno', 'regno', 'studentid'], `3BR24CA${String(100 + idx).padStart(3, '0')}`).toUpperCase();
    const name = pick(obj, ['name', 'studentname', 'fullname'], `Student ${usn}`);
    const rawGender = pick(obj, ['gender', 'sex'], 'Male').toLowerCase();
    const gender = rawGender.startsWith('f') || rawGender === 'girl' ? 'Female' : 'Male';
    const department = pick(obj, ['department', 'dept', 'branch', 'course'], 'MCA (Computer Applications)');
    const semester = pick(obj, ['semester', 'sem', 'year'], '3rd Sem');
    const firstWord = name.split(' ')[0].toLowerCase().replace(/[^a-z0-9]/g, '') || 'student';
    const email = pick(
      obj,
      ['email', 'collegeemail', 'mail', 'emailid'],
      `${firstWord}.${usn.toLowerCase()}@bitm.edu.in`
    );
    const phone = pick(obj, ['phone', 'phonenumber', 'mobile', 'contact'], '');
    const rawVehicle = pick(obj, ['vehicletype', 'vehicle'], 'None');
    const vehicleType = rawVehicle.toLowerCase().includes('car')
      ? 'Car'
      : rawVehicle.toLowerCase().includes('bike') || rawVehicle.toLowerCase().includes('scooter')
        ? 'Bike'
        : 'None';
    const vehicleModel = pick(obj, ['vehiclemodel', 'model', 'vehiclenumber', 'plate'], '');

    return {
      id: `stu-${usn.toLowerCase()}`,
      role: 'student',
      usn,
      name,
      gender,
      department,
      semester,
      email,
      phone,
      vehicleType,
      vehicleModel,
      avatarColor:
        gender === 'Female' ? 'from-pink-500 to-rose-600' : 'from-indigo-500 to-violet-600',
    };
  });
}
