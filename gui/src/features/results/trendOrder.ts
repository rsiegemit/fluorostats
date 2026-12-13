/** How trend.csv's `order` joins the groups a trend's tests ran over, first to last ("A < B < C", `table_stats.ORDER_SEP`). */
export const ORDER_SEP = " < ";

/** The groups a trend's tests ran over, first to last; none when no order is recorded. */
export const orderOf = (tr: { order: string }): string[] => (tr.order ? tr.order.split(ORDER_SEP) : []);
