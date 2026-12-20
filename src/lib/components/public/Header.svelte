<script lang="ts">
	import { page } from '$app/state';
	import { Menu } from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import { buttonVariants } from '#lib/components/ui/button/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';

	const navItems = [
		{ href: '/(public)/quizzes', label: 'Browse Quizzes', exact: false },
		{ href: '/(public)/docs', label: 'Docs', exact: false },
		{ href: '/(public)/about', label: 'About', exact: false }
	] as const;

	let mobileOpen = $state(false);
	let scrolled = $state(false);

	function isActive(href: (typeof navItems)[number]['href'], exact: boolean) {
		// navItems hold Kit route IDs; compare against the resolved URL pathname.
		const path = resolve(href);
		if (exact) return page.url.pathname === path;
		return page.url.pathname === path || page.url.pathname.startsWith(path + '/');
	}

	$effect(() => {
		const onScroll = () => {
			scrolled = window.scrollY > 8;
		};
		onScroll();
		window.addEventListener('scroll', onScroll, { passive: true });
		return () => window.removeEventListener('scroll', onScroll);
	});

	$effect(() => {
		if (!mobileOpen) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') mobileOpen = false;
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});
</script>

<header
	class="sticky top-0 z-40 w-full border-b transition-colors duration-200
		{scrolled
		? 'border-border bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/60'
		: 'border-transparent bg-background'}"
>
	<div class="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
		<a
			href={resolve('/(public)')}
			class="flex items-center gap-2 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		>
			<span
				class="inline-flex h-8 w-8 items-center justify-center rounded-md bg-primary font-bold text-primary-foreground"
			>
				S
			</span>
			<span class="text-lg font-semibold tracking-tight">SupaQuiz</span>
		</a>

		<nav class="hidden items-center gap-1 md:flex" aria-label="Primary">
			{#each navItems as item (item.href)}
				<a
					href={resolve(item.href)}
					class="flex min-h-11 items-center rounded-md px-3 py-2 text-sm font-medium transition-colors
						{isActive(item.href, item.exact)
						? 'text-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
					aria-current={isActive(item.href, item.exact) ? 'page' : undefined}
				>
					{item.label}
				</a>
			{/each}
		</nav>

		<div class="hidden items-center gap-2 md:flex">
			<a
				href={resolve('/admin/login')}
				class="inline-flex h-10 min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
			>
				Admin Login
			</a>
			<a
				href={resolve('/(public)/quizzes')}
				class={buttonVariants({ size: 'default' }) + ' min-h-11'}
			>
				Login
			</a>
		</div>

		<button
			onclick={() => (mobileOpen = true)}
			class="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:hidden"
			aria-label="Open menu"
			aria-expanded={mobileOpen}
		>
			<Menu class="h-5 w-5" />
		</button>
	</div>
</header>

<Sheet.Root bind:open={mobileOpen}>
	<Sheet.Content side="right" class="w-full max-w-xs p-0">
		<div class="flex h-16 items-center justify-between border-b px-4">
			<a
				href={resolve('/(public)')}
				onclick={() => (mobileOpen = false)}
				class="flex items-center gap-2"
			>
				<span
					class="inline-flex h-8 w-8 items-center justify-center rounded-md bg-primary font-bold text-primary-foreground"
				>
					S
				</span>
				<span class="text-lg font-semibold tracking-tight">SupaQuiz</span>
			</a>
		</div>
		<nav class="flex flex-col gap-1 p-4" aria-label="Mobile">
			{#each navItems as item (item.href)}
				<a
					href={resolve(item.href)}
					onclick={() => (mobileOpen = false)}
					class="flex min-h-11 items-center rounded-md px-3 py-2.5 text-sm font-medium transition-colors
						{isActive(item.href, item.exact)
						? 'bg-accent text-accent-foreground'
						: 'text-muted-foreground hover:bg-accent hover:text-foreground'}"
					aria-current={isActive(item.href, item.exact) ? 'page' : undefined}
				>
					{item.label}
				</a>
			{/each}
		</nav>
		<div class="mt-auto flex flex-col gap-2 border-t p-4">
			<a
				href={resolve('/admin/login')}
				onclick={() => (mobileOpen = false)}
				class="inline-flex h-11 items-center justify-center rounded-md px-4 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
			>
				Admin Login
			</a>
			<a
				href={resolve('/(public)/quizzes')}
				onclick={() => (mobileOpen = false)}
				class={buttonVariants({ class: 'h-11 w-full' })}
			>
				Login
			</a>
		</div>
	</Sheet.Content>
</Sheet.Root>
