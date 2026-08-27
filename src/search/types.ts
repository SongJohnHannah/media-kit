export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchSection {
  query: string;
  items: SearchResult[];
}
