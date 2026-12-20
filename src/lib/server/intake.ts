/**
 * Parsing helpers for quiz intake form data, shared by the results and
 * grading server modules.
 */

/**
 * Parse participant name/email from the intake form data JSON.
 * The intake form data is stored as a JSON array of { field, value } entries,
 * or as a plain object keyed by field name. Both shapes are tolerated.
 */
export function parseIntake(intakeFormData: unknown): {
	name: string;
	email: string;
	raw: unknown;
} {
	if (intakeFormData == null) {
		return { name: 'Anonymous', email: '', raw: null };
	}

	let record: Record<string, unknown> = {};
	if (Array.isArray(intakeFormData)) {
		for (const entry of intakeFormData) {
			if (entry && typeof entry === 'object' && 'field' in entry && 'value' in entry) {
				const field = String((entry as Record<string, unknown>).field).toLowerCase();
				record[field] = (entry as Record<string, unknown>).value;
			}
		}
	} else if (typeof intakeFormData === 'object') {
		record = intakeFormData as Record<string, unknown>;
	}

	const nameKeys = ['name', 'fullname', 'full_name', 'participantname'];
	const emailKeys = ['email', 'e-mail', 'mail'];

	let name = '';
	for (const key of nameKeys) {
		if (record[key] != null && String(record[key]).trim()) {
			name = String(record[key]).trim();
			break;
		}
	}

	let email = '';
	for (const key of emailKeys) {
		if (record[key] != null && String(record[key]).trim()) {
			email = String(record[key]).trim();
			break;
		}
	}

	return { name: name || 'Anonymous', email, raw: intakeFormData };
}
