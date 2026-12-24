<script lang="ts">
	import { ExternalLink } from '@lucide/svelte';
	import { resolve } from '$app/paths';

	const year = new Date().getFullYear();

	const linkColumns = [
		{
			title: 'Explore',
			links: [
				{ href: '/(public)/quizzes', label: 'Browse Quizzes' },
				{ href: '/(public)/docs', label: 'Documentation' },
				{ href: '/(public)/about', label: 'About' }
			]
		},
		{
			title: 'Account',
			links: [
				{ href: '/admin/login', label: 'Admin Login' },
				{ href: '/(public)/quizzes', label: 'Participant Login' }
			]
		}
	] as const;
</script>

<footer class="border-t bg-background">
	<div class="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
		<div class="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
			<div class="space-y-3">
				<div class="flex items-center gap-2">
					<span
						class="inline-flex h-8 w-8 items-center justify-center rounded-md bg-primary font-bold text-primary-foreground"
					>
						S
					</span>
					<span class="text-lg font-semibold tracking-tight">SupaQuiz</span>
				</div>
				<p class="max-w-xs text-sm text-muted-foreground">
					An open-source, self-hosted quiz platform. Build quizzes, collect responses, and grade
					automatically — all on your own server.
				</p>
				<span
					class="inline-flex items-center rounded-full border bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
				>
					v0.0.3
				</span>
			</div>

			{#each linkColumns as column (column.title)}
				<div class="space-y-3">
					<h2 class="text-sm font-semibold text-foreground">{column.title}</h2>
					<ul class="space-y-2">
						{#each column.links as link (link.href)}
							<li>
								<a
									href={resolve(link.href)}
									class="rounded text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
								>
									{link.label}
								</a>
							</li>
						{/each}
					</ul>
				</div>
			{/each}
		</div>

		<div class="mt-10 flex flex-col items-center justify-between gap-4 border-t pt-6 sm:flex-row">
			<p class="text-sm text-muted-foreground">
				© {year} SupaQuiz. Licensed under the MIT License.
			</p>
			<div class="flex items-center gap-4">
				<span
					class="inline-flex items-center rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground"
				>
					Self-hosted with SupaQuiz
				</span>
				<a
					href="https://github.com/yihaozhadan/supaquiz"
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
					aria-label="GitHub repository"
				>
					<ExternalLink class="h-5 w-5" />
				</a>
			</div>
		</div>
	</div>
</footer>
