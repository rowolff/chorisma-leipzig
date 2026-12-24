import type {
	CreateNewsPost,
	NewsCategory,
	NewsTargetAudience,
	UpdateNewsPost,
} from '@chorisma/shared';
import { apiFetch } from './client';

export interface NewsAttachmentItem {
	id: string;
	fileName: string;
	contentType: string;
	sizeBytes: number;
	createdAt: number;
}

export interface NewsPostItem {
	id: string;
	title: string;
	bodyMarkdown: string;
	category: NewsCategory;
	pinned: boolean;
	authorName: string;
	emailTargetAudience: NewsTargetAudience | null;
	emailSentAt: number | null;
	emailRecipientCount: number | null;
	publishedAt: number;
	createdAt: number;
	updatedAt: number;
	attachments: NewsAttachmentItem[];
}

export async function fetchNewsFeed(
	category?: NewsCategory,
): Promise<NewsPostItem[]> {
	const query = category ? `?category=${encodeURIComponent(category)}` : '';
	const res = await apiFetch<{ posts: NewsPostItem[] }>(`/api/news${query}`);
	return res.posts;
}

export async function fetchBoardNews(): Promise<NewsPostItem[]> {
	const res = await apiFetch<{ posts: NewsPostItem[] }>('/api/board/news');
	return res.posts;
}

export async function uploadNewsPdfAttachment(
	file: File,
): Promise<NewsAttachmentItem> {
	const formData = new FormData();
	formData.append('file', file);
	const res = await apiFetch<{ ok: boolean; attachment: NewsAttachmentItem }>(
		'/api/board/news/attachments',
		{
			method: 'POST',
			body: formData,
		},
	);
	return res.attachment;
}

export async function deleteNewsDraftAttachment(
	id: string,
): Promise<{ ok: boolean }> {
	return apiFetch<{ ok: boolean }>(`/api/board/news/attachments/${id}`, {
		method: 'DELETE',
	});
}

export async function publishNewsPost(payload: CreateNewsPost): Promise<{
	ok: boolean;
	id: string;
	emailDispatched: boolean;
	emailRecipientCount: number;
}> {
	return apiFetch('/api/board/news', {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

export async function updateNewsPost(
	id: string,
	payload: UpdateNewsPost,
): Promise<{ ok: boolean }> {
	return apiFetch(`/api/board/news/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload),
	});
}

export async function deleteNewsPost(id: string): Promise<{ ok: boolean }> {
	return apiFetch(`/api/board/news/${id}`, {
		method: 'DELETE',
	});
}

export function getNewsAttachmentUrl(id: string): string {
	const base = import.meta.env.PUBLIC_API_BASE_URL ?? '';
	return `${base}/api/news/attachments/${encodeURIComponent(id)}`;
}
