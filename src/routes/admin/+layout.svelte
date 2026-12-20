<script lang="ts">
	import { page } from '$app/state';
	import AdminLayout from '#lib/components/admin/AdminLayout.svelte';

	let { children } = $props();
</script>

{#if page.url.pathname === '/admin/login'}
	{@render children()}
{:else}
	<AdminLayout pendingGrading={page.data.pendingCount ?? 0}>{@render children()}</AdminLayout>
{/if}
