import assert from "node:assert/strict";
import test from "node:test";
import {assertMembershipAuthorizes,assertOrganizationPermission,hasOrganizationPermission} from "../src/server/auth/authorization";
test("owners can perform all organization and project actions",()=>{assert.equal(hasOrganizationPermission("owner","organization:delete"),true);assert.equal(hasOrganizationPermission("owner","ownership:transfer"),true);assert.equal(hasOrganizationPermission("owner","project:delete"),true);});
test("admins can manage members but cannot delete organizations or transfer ownership",()=>{assert.equal(hasOrganizationPermission("admin","membership:manage"),true);assert.equal(hasOrganizationPermission("admin","organization:delete"),false);assert.equal(hasOrganizationPermission("admin","ownership:transfer"),false);});
test("members cannot administer organizations or delete projects",()=>{assert.equal(hasOrganizationPermission("member","project:read"),true);assert.equal(hasOrganizationPermission("member","project:create"),true);assert.equal(hasOrganizationPermission("member","project:delete"),false);assert.equal(hasOrganizationPermission("member","membership:manage"),false);assert.equal(hasOrganizationPermission("member","ai:chat"),true);});
test("assertion rejects a permission not granted to the role",()=>{assert.throws(()=>assertOrganizationPermission("member","organization:update"),/Forbidden/);});
test("active membership authorizes matching user, organization and role",()=>{
 const membership={organizationId:"org-a",userId:"user-a",role:"member" as const};
 assertMembershipAuthorizes(membership,{organizationId:"org-a",userId:"user-a"},"project:create");
});
test("missing or mismatched membership is rejected",()=>{
 assert.throws(()=>assertMembershipAuthorizes(null,{organizationId:"org-a",userId:"user-a"},"project:read"),/active organization membership/);
 assert.throws(()=>assertMembershipAuthorizes({organizationId:"org-b",userId:"user-a",role:"owner"},{organizationId:"org-a",userId:"user-a"},"project:read"),/active organization membership/);
 assert.throws(()=>assertMembershipAuthorizes({organizationId:"org-a",userId:"user-b",role:"owner"},{organizationId:"org-a",userId:"user-a"},"project:read"),/active organization membership/);
});
test("membership role must grant the requested action",()=>{
 assert.throws(()=>assertMembershipAuthorizes({organizationId:"org-a",userId:"user-a",role:"member"},{organizationId:"org-a",userId:"user-a"},"project:delete"),/organization permission/);
 assert.throws(()=>assertMembershipAuthorizes({organizationId:"org-a",userId:"user-a",role:"admin"},{organizationId:"org-a",userId:"user-a"},"ownership:transfer"),/organization permission/);
});
test("agent permissions split reads from management",()=>{
 assert.equal(hasOrganizationPermission("owner","agent:manage"),true);
 assert.equal(hasOrganizationPermission("admin","agent:manage"),true);
 assert.equal(hasOrganizationPermission("member","agent:manage"),false);
 assert.equal(hasOrganizationPermission("member","agent:read"),true);
 assert.throws(()=>assertOrganizationPermission("member","agent:manage"),/Forbidden/);
});
