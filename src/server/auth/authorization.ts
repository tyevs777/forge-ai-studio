import type { PoolClient } from "pg";

export type OrganizationRole="owner"|"admin"|"member";
export type OrganizationAction="organization:read"|"organization:update"|"organization:delete"|"membership:manage"|"ownership:transfer"|"project:read"|"project:create"|"project:update"|"project:delete"|"ai:chat"|"agent:read"|"agent:manage";
const permissions:Record<OrganizationRole,ReadonlySet<OrganizationAction>>={
 owner:new Set(["organization:read","organization:update","organization:delete","membership:manage","ownership:transfer","project:read","project:create","project:update","project:delete","ai:chat","agent:read","agent:manage"]),
 admin:new Set(["organization:read","organization:update","membership:manage","project:read","project:create","project:update","project:delete","ai:chat","agent:read","agent:manage"]),
 member:new Set(["organization:read","project:read","project:create","project:update","ai:chat","agent:read"]),
};
export type OrganizationMembership={organizationId:string;userId:string;role:OrganizationRole};
export function hasOrganizationPermission(role:OrganizationRole,action:OrganizationAction):boolean{return permissions[role].has(action);}
export function assertOrganizationPermission(role:OrganizationRole,action:OrganizationAction):void{if(!hasOrganizationPermission(role,action))throw new Error("Forbidden: organization permission required.");}
export function assertMembershipAuthorizes(
  membership:OrganizationMembership|null|undefined,
  expected:{organizationId:string;userId:string},
  action:OrganizationAction,
):asserts membership is OrganizationMembership{
  if(!membership||membership.organizationId!==expected.organizationId||membership.userId!==expected.userId){
    throw new Error("Forbidden: active organization membership required.");
  }
  assertOrganizationPermission(membership.role,action);
}

/** Call inside a transaction before querying tenant-owned rows. */
export async function beginAuthorizedTenantContext(
  client: PoolClient,
  userId: string,
  organizationId: string,
  action: OrganizationAction,
): Promise<OrganizationMembership> {
  if (!userId || !organizationId) throw new Error("Authenticated user and organization context are required.");
  await client.query("SELECT set_config('app.current_user_id',$1,true)", [userId]);
  const result = await client.query<{ organization_id: string; user_id: string; role: OrganizationRole }>(
    "SELECT organization_id, user_id, role FROM organization_memberships WHERE user_id = $1 AND organization_id = $2 AND status = 'active' LIMIT 1",
    [userId, organizationId],
  );
  const row = result.rows[0];
  const membership: OrganizationMembership | null = row
    ? { organizationId: row.organization_id, userId: row.user_id, role: row.role }
    : null;
  assertMembershipAuthorizes(membership, { organizationId, userId }, action);
  await client.query("SELECT set_config('app.current_organization_id',$1,true)", [organizationId]);
  return membership;
}
