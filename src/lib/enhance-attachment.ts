import { enhance, type SubmitFunction } from '$app/forms';
import { fromAction, type Attachment } from 'svelte/attachments';

/**
 * SvelteKit's `enhance` is still an action, but Svelte 5 deprecates `use:`
 * directives in favor of attachments (`{@attach ...}`). This wraps `enhance`
 * so forms can progressively enhance themselves with:
 *
 * ```svelte
 * {@attach enhanceAttachment(handleSubmit)}
 * ```
 *
 * instead of the deprecated `use:enhance={handleSubmit}`.
 *
 * The attachment runs once when the form mounts (like the action did); the
 * submit handler is only invoked when the form is submitted.
 */
export function enhanceAttachment(handler: SubmitFunction): Attachment<HTMLFormElement> {
	return fromAction<HTMLFormElement, SubmitFunction>(enhance, () => handler);
}
