export type Label = 'Confirmed' | 'Unclear' | 'Missing';

export type Category =
  | 'Deliverable'
  | 'Pages'
  | 'Feature'
  | 'Exclusion'
  | 'Style'
  | 'Timeline'
  | 'Budget'
  | 'Content owner'
  | 'Definition of done';

export interface Evidence {
  quote: string; // always an exact slice of the pasted text
  start: number;
  end: number;
  sentence: string;
}

export type ItemModality =
  | 'confirmed'
  | 'unclear_hedged'
  | 'unclear_scope'
  | 'unclear_negated'
  | 'unclear_section'
  | 'excluded'
  | 'contradiction';

export interface Item {
  id: string;
  category: Category;
  label: Label;
  title: string;
  evidence?: Evidence; // Missing items have none
  note?: string;
  domain?: string;
  parentId?: string;
  childIds?: string[];
  conflictWithIds?: string[];
  subsumedById?: string;
  subsumesIds?: string[];
  modality?: ItemModality;
}
