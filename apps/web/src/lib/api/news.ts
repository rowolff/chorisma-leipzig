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
	commentCount: number;
}

export interface NewsListResponse {
	posts: NewsPostItem[];
	total: number;
	page: number;
	limit: number;
	totalPages: number;
}

export interface NewsCommentItem {
	id: string;
	postId: string;
	authorName: string;
	authorAvatarUrl: string | null;
	body: string;
	isOwn: boolean;
	isHidden: boolean;
	hiddenAt: number | null;
	hiddenReason: string | null;
	editedAt: number | null;
	createdAt: number;
	updatedAt: number;
}

export interface NewsDetailResponse {
	post: NewsPostItem;
	comments: NewsCommentItem[];
}

export async function fetchNewsPage(options?: {
	page?: number;
	limit?: number;
	q?: string;
	category?: NewsCategory;
	sort?: 'pinned' | 'latest';
}): Promise<NewsListResponse> {
	const params = new URLSearchParams();
	if (options?.page) params.set('page', String(options.page));
	if (options?.limit) params.set('limit', String(options.limit));
	if (options?.q?.trim()) params.set('q', options.q.trim());
	if (options?.category) params.set('category', options.category);
	if (options?.sort) params.set('sort', options.sort);
	const qs = params.toString();
	return apiFetch<NewsListResponse>(`/api/news${qs ? `?${qs}` : ''}`);
}

export async function fetchNewsFeed(
	category?: NewsCategory,
	limit = 5,
	sort: 'pinned' | 'latest' = 'latest',
): Promise<NewsPostItem[]> {
	const res = await fetchNewsPage({ category, page: 1, limit, sort });
	return res.posts;
}

export async function fetchNewsPostDetail(
	id: string,
): Promise<NewsDetailResponse> {
	return apiFetch<NewsDetailResponse>(`/api/news/${encodeURIComponent(id)}`);
}

export async function createNewsComment(
	postId: string,
	body: string,
): Promise<NewsCommentItem> {
	const res = await apiFetch<{ ok: boolean; comment: NewsCommentItem }>(
		`/api/news/${encodeURIComponent(postId)}/comments`,
		{
			method: 'POST',
			body: JSON.stringify({ body }),
		},
	);
	return res.comment;
}

export async function updateNewsComment(
	commentId: string,
	body: string,
): Promise<{ ok: boolean; id: string; editedAt: number }> {
	return apiFetch(`/api/news/comments/${encodeURIComponent(commentId)}`, {
		method: 'PATCH',
		body: JSON.stringify({ body }),
	});
}

export async function deleteNewsComment(
	commentId: string,
): Promise<{ ok: boolean }> {
	return apiFetch(`/api/news/comments/${encodeURIComponent(commentId)}`, {
		method: 'DELETE',
	});
}

export async function setNewsCommentVisibility(
	commentId: string,
	hidden: boolean,
	reason?: string,
): Promise<{ ok: boolean }> {
	return apiFetch(
		`/api/board/news/comments/${encodeURIComponent(commentId)}/visibility`,
		{
			method: 'PATCH',
			body: JSON.stringify({
				hidden,
				reason: reason?.trim() || undefined,
			}),
		},
	);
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
