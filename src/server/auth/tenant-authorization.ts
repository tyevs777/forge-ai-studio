import "server-only";
import type { PoolClient } from "pg";
import {
  assertMembershipAuthorizes,
  beginAuthorizedTenantContext,
  type OrganizationAction,
  type OrganizationMembership,
} from "./authorization";
import { findActiveMembership } from "./membership";
import { getDatabasePool } from "../db/pool";

/** Resolves active membership from the authenticated internal user ID and checks the action. */
export async function authorizeOrganizationAction(
  userId: string,
  organizationId: string,
  action: OrganizationAction,
): Promise<OrganizationMembership> {
  if (!userId || !organizationId) throw new Error("Authenticated user and organization context are required.");
  const membership = await findActiveMembership(userId, organizationId);
  assertMembershipAuthorizes(membership, { organizationId, userId }, action);
  return membership;
}

/**
 * Resolves active membership and checks the action inside the same transaction that then
 * gains tenant context, avoiding a TOCTOU gap between authorization and tenant data access.
 */
export async function withAuthorizedTenantTransaction<T>(
  userId: string,
  organizationId: string,
  action: OrganizationAction,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!userId || !organizationId) throw new Error("Authenticated user and organization context are required.");
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    await beginAuthorizedTenantContext(client, userId, organizationId, action);
    const value = await operation(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
