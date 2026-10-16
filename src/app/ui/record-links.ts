/** Where the page of a record lives, for places that list records of every kind (my activities, search, automation). */
const ROUTES: Record<string, (id: string) => string> = {
  "billing.invoice": (id) => `/billing/${id}`,
  "catalog.product": (id) => `/catalog/products/${id}`,
  "coldstorage.contract": (id) => `/coldstorage/${id}`,
  "contacts.party": (id) => `/contacts/${id}`,
  "crm.lead": (id) => `/crm/leads/${id}`,
  "expenses.expense": (id) => `/expenses/${id}`,
  "helpdesk.ticket": (id) => `/helpdesk/tickets/${id}`,
  "hr.employee": (id) => `/hr/employees/${id}`,
  "interior.project": (id) => `/interior/projects/${id}`,
  "manufacturing.order": (id) => `/manufacturing/orders/${id}`,
  "manufacturing.bom": (id) => `/manufacturing/boms/${id}`,
  "pharmacy.prescription": (id) => `/pharmacy/prescriptions/${id}`,
  "projects.project": (id) => `/projects/${id}`,
  "projects.task": (id) => `/projects/tasks/${id}`,
  "purchase.order": (id) => `/purchase/${id}`,
  "sales.order": (id) => `/sales/${id}`,
  "subscriptions.subscription": (id) => `/subscriptions/${id}`,
};

export const recordHref = (entity: string, id: string): string | null => ROUTES[entity]?.(id) ?? null;

/** Kinds of record that have a page, for pickers. */
export const LINKED_ENTITIES = Object.keys(ROUTES);
