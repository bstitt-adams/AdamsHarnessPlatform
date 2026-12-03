/**
 * GoHighLevel Integration Service
 * 
 * Provides integration with GoHighLevel CRM for:
 * - Creating tasks from To-Dos
 * - Syncing team members as users/contacts
 * 
 * API Documentation: https://highlevel.stoplight.io/docs/integrations
 */

// GHL API Types
export interface GHLConfig {
  apiKey: string;
  locationId: string;
  baseUrl?: string;
}

export interface GHLContact {
  id?: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  tags?: string[];
  customFields?: Record<string, string>;
  source?: string;
}

export interface GHLOpportunity {
  id?: string;
  name: string;
  pipelineId: string;
  pipelineStageId: string;
  status: "open" | "won" | "lost" | "abandoned";
  contactId?: string;
  monetaryValue?: number;
  assignedTo?: string;
  customFields?: Record<string, string>;
}

export interface GHLTask {
  id?: string;
  title: string;
  body?: string;
  dueDate: string;
  assignedTo?: string;
  contactId?: string;
  completed?: boolean;
}

export interface GHLWorkflowTrigger {
  workflowId: string;
  contactId?: string;
  customData?: Record<string, unknown>;
}

export interface GHLCalendarEvent {
  calendarId: string;
  title: string;
  startTime: string;
  endTime: string;
  contactId?: string;
  assignedUserId?: string;
  notes?: string;
}

// API Response types
interface GHLApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * GoHighLevel API Client
 */
export class GoHighLevelClient {
  private apiKey: string;
  private locationId: string;
  private baseUrl: string;

  constructor(config: GHLConfig) {
    this.apiKey = config.apiKey;
    this.locationId = config.locationId;
    this.baseUrl = config.baseUrl || "https://services.leadconnectorhq.com";
  }

  private async request<T>(
    endpoint: string,
    method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
    body?: unknown
  ): Promise<GHLApiResponse<T>> {
    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method,
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "Version": "2021-07-28",
        },
        body: body ? JSON.stringify(body) : undefined,
      });

      if (!response.ok) {
        const errorText = await response.text();
        return { success: false, error: `API Error: ${response.status} - ${errorText}` };
      }

      const data = await response.json();
      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  }

  // =========================================================================
  // CONTACTS
  // =========================================================================

  async createContact(contact: GHLContact): Promise<GHLApiResponse<GHLContact>> {
    return this.request<GHLContact>(`/contacts/`, "POST", {
      ...contact,
      locationId: this.locationId,
    });
  }

  async updateContact(id: string, contact: Partial<GHLContact>): Promise<GHLApiResponse<GHLContact>> {
    return this.request<GHLContact>(`/contacts/${id}`, "PUT", contact);
  }

  async getContact(id: string): Promise<GHLApiResponse<GHLContact>> {
    return this.request<GHLContact>(`/contacts/${id}`);
  }

  async searchContacts(query: string): Promise<GHLApiResponse<GHLContact[]>> {
    return this.request<GHLContact[]>(
      `/contacts/search?locationId=${this.locationId}&query=${encodeURIComponent(query)}`
    );
  }

  async addTagToContact(contactId: string, tags: string[]): Promise<GHLApiResponse<void>> {
    return this.request<void>(`/contacts/${contactId}/tags`, "POST", { tags });
  }

  // =========================================================================
  // OPPORTUNITIES
  // =========================================================================

  async createOpportunity(opportunity: GHLOpportunity): Promise<GHLApiResponse<GHLOpportunity>> {
    return this.request<GHLOpportunity>(`/opportunities/`, "POST", opportunity);
  }

  async updateOpportunity(id: string, opportunity: Partial<GHLOpportunity>): Promise<GHLApiResponse<GHLOpportunity>> {
    return this.request<GHLOpportunity>(`/opportunities/${id}`, "PUT", opportunity);
  }

  async getOpportunity(id: string): Promise<GHLApiResponse<GHLOpportunity>> {
    return this.request<GHLOpportunity>(`/opportunities/${id}`);
  }

  async updateOpportunityStatus(
    id: string,
    status: GHLOpportunity["status"]
  ): Promise<GHLApiResponse<GHLOpportunity>> {
    return this.request<GHLOpportunity>(`/opportunities/${id}/status`, "PUT", { status });
  }

  // =========================================================================
  // TASKS
  // =========================================================================

  async createTask(task: GHLTask): Promise<GHLApiResponse<GHLTask>> {
    return this.request<GHLTask>(`/contacts/${task.contactId}/tasks`, "POST", task);
  }

  async updateTask(contactId: string, taskId: string, task: Partial<GHLTask>): Promise<GHLApiResponse<GHLTask>> {
    return this.request<GHLTask>(`/contacts/${contactId}/tasks/${taskId}`, "PUT", task);
  }

  async completeTask(contactId: string, taskId: string): Promise<GHLApiResponse<GHLTask>> {
    return this.request<GHLTask>(`/contacts/${contactId}/tasks/${taskId}`, "PUT", { completed: true });
  }

  // =========================================================================
  // WORKFLOWS
  // =========================================================================

  async triggerWorkflow(trigger: GHLWorkflowTrigger): Promise<GHLApiResponse<void>> {
    return this.request<void>(
      `/workflows/${trigger.workflowId}/trigger`,
      "POST",
      {
        contactId: trigger.contactId,
        customData: trigger.customData,
      }
    );
  }

  // =========================================================================
  // CALENDAR
  // =========================================================================

  async createCalendarEvent(event: GHLCalendarEvent): Promise<GHLApiResponse<GHLCalendarEvent>> {
    return this.request<GHLCalendarEvent>(
      `/calendars/${event.calendarId}/events`,
      "POST",
      event
    );
  }

  async getCalendars(): Promise<GHLApiResponse<{ id: string; name: string }[]>> {
    return this.request<{ id: string; name: string }[]>(
      `/calendars/?locationId=${this.locationId}`
    );
  }
}

export async function getGHLClientFromSettings(): Promise<GoHighLevelClient | null> {
  // This would typically fetch from Firestore settings
  // For now, return null if not configured
  const apiKey = process.env.GHL_API_KEY;
  const locationId = process.env.GHL_LOCATION_ID;

  if (!apiKey || !locationId) {
    return null;
  }

  return new GoHighLevelClient({ apiKey, locationId });
}
