export function mergeMailDraftRows<T extends {draftKey:string;draftId?:string}>(current:T[],incoming:T[]):T[]
