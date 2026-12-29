// Запрет команд настройкой приложения (profile: policy: true). Запрет только сужает права модели; правило — specrt.Policy.
export function policyEnabled(profile: any): boolean {
  const v = profile.policy;
  if (v !== undefined && typeof v !== 'boolean') throw new Error('profile.yaml: policy — true или false: источник запретов задаёт приложение (app.Options.Policy или Service.SetPolicy)');
  return v === true;
}
