// Type declarations for the local @hatch/space-sdk/fields shim.
// Keyed by the Actions type the caller passes, mirroring the real
// macro: FIELDS.<action>.<field> yields the field's HTML attributes.
export type ActionFields<TActions> = {
  readonly [K in keyof TActions]: {
    readonly [field: string]: { readonly name: string };
  };
};
export declare function actionFields<
  TActions = Record<string, unknown>,
>(): ActionFields<TActions>;
