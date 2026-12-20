import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	ADMIN_USER: { schema: (input) => input },
	ADMIN_PASS_HASH: { schema: (input) => input },
	DATA_DIR: { schema: (input) => input },
	COOKIE_SECURE: { schema: (input) => input },
	SESSION_SECRET: { schema: (input) => input },
	DATABASE_URL: { schema: (input) => input }
});
