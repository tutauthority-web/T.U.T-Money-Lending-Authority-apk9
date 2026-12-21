/**
 * Single source of truth for profile completion percentage across Profile & Security views.
 */
export function calculateProfileCompleteness(profile: Record<string, any> | null | undefined): number {
  if (!profile) return 0;
  const fields = [
    profile.name,
    profile.nid,
    profile.address,
    profile.occupation,
    profile.phone,
    profile.email,
    profile.photoUrl,
    profile.fatherName,
    profile.motherName,
    profile.dob,
    profile.bloodGroup,
    profile.emergencyContact,
    profile.nomineeName,
    profile.nomineeRelation,
    profile.permanentAddress,
    profile.referenceContact,
  ];
  const filled = fields.filter((val) =>
    typeof val === 'string' ? val.trim().length > 0 : Boolean(val)
  ).length;
  return Math.round((filled / fields.length) * 100);
}
