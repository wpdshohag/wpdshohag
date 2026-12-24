import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { Page } from "@web/api";
import { api } from "./api";
import { ask } from "./till";

/** A list of the server that grows as the person scrolls. */
export function useList<T, M = object>(key: string[], path: string, filters: Record<string, string>) {
  const [pulled, setPulled] = useState(false);
  const query = useInfiniteQuery({
    queryKey: [...key, filters], initialPageParam: 1, placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) => api<Page<T, M>>("GET", `${path}?${ask({ ...filters, page: String(pageParam) })}`),
    getNextPageParam: ({ meta }) => (meta.page < meta.pages ? meta.page + 1 : undefined),
  });
  const rows = useMemo(() => query.data?.pages.flatMap((page) => page.data) ?? [], [query.data]);
  return {
    query, rows, meta: query.data?.pages[0].meta,
    more: () => { if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage(); },
    pulled, pull: async () => { setPulled(true); await query.refetch(); setPulled(false); },
  };
}
