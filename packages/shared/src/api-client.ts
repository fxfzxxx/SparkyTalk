/**
 * Minimal typed client for the SparkyTalk API, shared by admin (web) and mobile.
 * Uses fetch only, so it runs in browsers, React Native and Node.
 */
import type {
  AddSiteItemInput,
  CreateEmployeeInput,
  CreateScheduleInput,
  CreateSiteInput,
  Employee,
  SetLoginInput,
  SetRoomProgressInput,
  SetSiteItemStatusInput,
  SetSiteLocationInput,
  Site,
  SiteItem,
  SiteProgress,
  SiteRow,
  SiteVisitEventInput,
  UpdateEmployeeInput,
  UpdateScheduleInput,
  UpdateSiteInput,
} from "./schemas/domain";
import type { BlueprintExtraction, CommandInterpretation, ProposedAction } from "./schemas/ai";
import type { LocalDate } from "./dates";
import type {
  CountTask,
  CreateCountTasksInput,
  CreateVanInput,
  FinishCountInput,
  Inventory,
  InventoryDetail,
  RecordStockInput,
  StockPlace,
  UpdateStockPlaceInput,
} from "./inventory";
import type { CreateMaterialInput, Material, MaterialRecord, RecordMaterialsInput, UpdateMaterialInput } from "./materials";
import type { WorkReport } from "./report";
import type { CommandStats, CommandStreamEvent } from "./progress";
import type { Role, SchedulePeriod, ScheduleEntryStatus, SiteVisitEventType, Stage } from "./enums";

export interface PlanRow {
  id: string;
  date: LocalDate;
  period: SchedulePeriod;
  status: ScheduleEntryStatus;
  notes: string | null;
  employeeId: string;
  employeeName: string;
  jobId: string;
  jobTitle: string;
  stage: Stage | null;
  siteId: string;
  siteName: string;
  siteLocation: Site["location"];
  siteGeofence: Site["geofence"];
}

/** Employee as listed by the API. */
export interface EmployeeRow extends Employee {
  active: boolean;
  /** Login name, only sent to owners/admins; null when the employee can't sign in. */
  username?: string | null;
}

export interface VisitRow {
  employeeId: string;
  employeeName: string;
  siteId: string;
  siteName: string;
  type: SiteVisitEventType;
  at: string;
}

export interface CommandProposal extends CommandInterpretation {
  proposalId: string;
  issues: { index: number; problem: string }[];
  /** Present on answers from the streaming endpoint. */
  stats?: CommandStats;
}

export interface BlueprintProposal extends BlueprintExtraction {
  proposalId: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API ${status}: ${JSON.stringify(body)}`);
    this.name = "ApiError";
  }
}

export interface Me {
  id: string;
  companyId: string;
  name: string;
  role: Role;
  companyName: string;
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Session token from `login`, sent as a bearer token. */
  getToken: () => string | null;
  /** Called when the API answers 401 to a signed-in request (session expired or revoked). */
  onUnauthorized?: () => void;
  /**
   * fetch to use for streamed answers. React Native's global fetch can't read a body
   * as it arrives (the progress would only show at the end): pass expo/fetch there.
   */
  streamingFetch?: typeof fetch;
}

export function createApiClient({
  baseUrl,
  getToken,
  onUnauthorized,
  streamingFetch,
}: ApiClientOptions) {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    const token = getToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
    if (init.body && typeof init.body === "string") headers.set("content-type", "application/json");
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, { ...init, headers });
    const body: unknown = await res.json().catch(() => null);
    if (res.status === 401 && token) onUnauthorized?.();
    if (!res.ok) throw new ApiError(res.status, body);
    return body as T;
  }
  /**
   * POST that answers with JSON lines (see /v1/ai/command/stream): calls onEvent for each
   * line and resolves with the result. Without a readable body it still works,
   * with the progress arriving all at once at the end.
   */
  async function streamLines<T>(
    path: string,
    data: unknown,
    onEvent: (e: CommandStreamEvent) => void,
  ): Promise<T> {
    const headers = new Headers({ "content-type": "application/json" });
    const token = getToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
    const res = await (streamingFetch ?? fetch)(`${baseUrl.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const body: unknown = await res.json().catch(() => null);
      if (res.status === 401 && token) onUnauthorized?.();
      throw new ApiError(res.status, body);
    }

    let result: T | undefined;
    const handle = (line: string) => {
      if (!line.trim()) return;
      const msg = JSON.parse(line) as
        | CommandStreamEvent
        | { type: "result"; proposal: T }
        | { type: "error"; status: number; body: unknown };
      if (msg.type === "result") result = msg.proposal;
      else if (msg.type === "error") throw new ApiError(msg.status, msg.body);
      else onEvent(msg);
    };

    const reader = res.body?.getReader();
    if (reader) {
      const decoder = new TextDecoder();
      let buffered = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffered += decoder.decode(value, { stream: true });
        const lines = buffered.split("\n");
        buffered = lines.pop() ?? "";
        lines.forEach(handle);
      }
      handle(buffered + decoder.decode());
    } else {
      (await res.text()).split("\n").forEach(handle);
    }
    if (result === undefined) throw new ApiError(502, { error: "stream_ended_without_result" });
    return result;
  }

  const post = <T>(path: string, data: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(data) });

  const put = <T>(path: string, data: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(data) });
  const patch = <T>(path: string, data: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(data) });

  return {
    /** Wrong username or password → ApiError 401; too many attempts → 429. */
    login: (username: string, password: string) =>
      post<{ token: string; user: Omit<Me, "companyName"> }>("/auth/login", { username, password }),
    logout: () => post<{ ok: true }>("/auth/logout", {}),
    me: () => request<Me>("/v1/me"),
    employees: () => request<EmployeeRow[]>("/v1/employees"),
    createEmployee: (input: CreateEmployeeInput) => post<{ id: string }>("/v1/employees", input),
    updateEmployee: (id: string, input: UpdateEmployeeInput) => patch(`/v1/employees/${id}`, input),
    /** Give an employee a login or change it; signs them out everywhere else. */
    setEmployeeLogin: (id: string, input: SetLoginInput) => put(`/v1/employees/${id}/login`, input),
    sites: () => request<SiteRow[]>("/v1/sites"),
    createSite: (input: CreateSiteInput) => post<{ id: string }>("/v1/sites", input),
    updateSite: (siteId: string, input: UpdateSiteInput) => patch(`/v1/sites/${siteId}`, input),
    setSiteLocation: (siteId: string, input: SetSiteLocationInput) =>
      put(`/v1/sites/${siteId}/location`, input),
    siteProgress: (siteId: string) => request<SiteProgress>(`/v1/sites/${siteId}/progress`),
    setRoomProgress: (siteId: string, input: SetRoomProgressInput) =>
      put(`/v1/sites/${siteId}/progress`, input),
    addSiteNote: (siteId: string, note: string, id?: string) =>
      post(`/v1/sites/${siteId}/notes`, { id, note }),
    addSiteItem: (siteId: string, input: AddSiteItemInput) =>
      post<SiteItem>(`/v1/sites/${siteId}/items`, input),
    setSiteItemStatus: (siteId: string, itemId: string, input: SetSiteItemStatusInput) =>
      patch(`/v1/sites/${siteId}/items/${itemId}`, input),
    deleteSiteItem: (siteId: string, itemId: string) =>
      request(`/v1/sites/${siteId}/items/${itemId}`, { method: "DELETE" }),
    /** The company's list, including materials no longer in use. */
    materials: () => request<Material[]>("/v1/materials"),
    createMaterial: (input: CreateMaterialInput) => post<Material>("/v1/materials", input),
    updateMaterial: (id: string, input: UpdateMaterialInput) => patch(`/v1/materials/${id}`, input),
    /** Everything brought to and left at a site, newest first. */
    siteMaterials: (siteId: string) => request<MaterialRecord[]>(`/v1/sites/${siteId}/materials`),
    recordMaterials: (siteId: string, input: RecordMaterialsInput) => post(`/v1/sites/${siteId}/materials`, input),
    /** Workers can only delete their own. */
    deleteMaterialRecord: (siteId: string, recordId: string) =>
      request(`/v1/sites/${siteId}/materials/${recordId}`, { method: "DELETE" }),
    /** Warehouse and vans, for everyone. */
    stockPlaces: () => request<StockPlace[]>("/v1/stock-places"),
    createVan: (input: CreateVanInput) => post<{ id: string }>("/v1/stock-places", input),
    updateStockPlace: (id: string, input: UpdateStockPlaceInput) => patch(`/v1/stock-places/${id}`, input),
    /** What the company has and where. */
    inventory: () => request<Inventory>("/v1/inventory"),
    inventoryItem: (materialId: string) => request<InventoryDetail>(`/v1/inventory/${materialId}`),
    recordStock: (input: RecordStockInput) => post("/v1/inventory", input),
    /** Only deliveries and counts; what went to a site is deleted at the site. */
    deleteStockChange: (id: string) => request(`/v1/inventory/changes/${id}`, { method: "DELETE" }),
    /** Workers get what they still have to count; managers all open tasks and the recently finished ones. */
    countTasks: () => request<CountTask[]>("/v1/count-tasks"),
    createCountTasks: (input: CreateCountTasksInput) => post("/v1/count-tasks", input),
    cancelCountTask: (id: string) => request(`/v1/count-tasks/${id}`, { method: "DELETE" }),
    finishCountTask: (id: string, input: FinishCountInput) => post(`/v1/count-tasks/${id}/done`, input),
    workReport: (from: LocalDate, to: LocalDate) => request<WorkReport>(`/v1/reports/work?from=${from}&to=${to}`),
    board: (date?: LocalDate) =>
      request<{ date: LocalDate; plan: PlanRow[]; visits: VisitRow[] }>(
        `/v1/schedule${date ? `?date=${date}` : ""}`,
      ),
    /** Planned entries between two dates (inclusive), optionally for one site. */
    scheduleRange: (from: LocalDate, to: LocalDate, siteId?: string) =>
      request<{ plan: PlanRow[] }>(
        `/v1/schedule/range?from=${from}&to=${to}${siteId ? `&siteId=${siteId}` : ""}`,
      ),
    createSchedule: (input: CreateScheduleInput) => post<{ created: number }>("/v1/schedule", input),
    updateSchedule: (id: string, input: UpdateScheduleInput) => put(`/v1/schedule/${id}`, input),
    cancelSchedule: (id: string) => request(`/v1/schedule/${id}`, { method: "DELETE" }),
    mySchedule: (date?: LocalDate) =>
      request<{ date: LocalDate; plan: PlanRow[]; visits: VisitRow[] }>(`/v1/schedule/me${date ? `?date=${date}` : ""}`),
    recordVisit: (input: SiteVisitEventInput) => post("/v1/visits", input),
    command: (transcript: string) => post<CommandProposal>("/v1/ai/command", { transcript }),
    /**
     * Like command, streaming what the AI is doing. Pass parentId to continue that proposal's
     * conversation (a reply, a correction or a chosen option); it is then superseded.
     */
    commandStream: (
      transcript: string,
      onEvent: (e: CommandStreamEvent) => void,
      parentId?: string,
    ) => streamLines<CommandProposal>("/v1/ai/command/stream", { transcript, parentId }, onEvent),
    uploadBlueprint: (file: Blob, filename: string) => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<BlueprintProposal>("/v1/ai/blueprint", { method: "POST", body: form });
    },
    confirmCommand: (proposalId: string, actions?: ProposedAction[]) =>
      post<{ applied: number }>(`/v1/ai/proposals/${proposalId}/confirm`, { actions }),
    confirmBlueprint: (proposalId: string, site: CreateSiteInput) =>
      post<{ site: { id: string } }>(`/v1/ai/proposals/${proposalId}/confirm`, { site }),
    reject: (proposalId: string) => post(`/v1/ai/proposals/${proposalId}/reject`, {}),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
