import { apiFetch } from './client';

export interface BoardSummary {
	members: {
		total: number;
		active: number;
		passive: number;
		trials: number;
	};
	scheduledRehearsals: number;
}

export async function fetchBoardSummary(): Promise<BoardSummary> {
	return apiFetch<BoardSummary>('/api/board/summary');
}
