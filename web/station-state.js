/** Préconditions communes à la démo, au live et aux réglages.
 * Sur une vraie station, l'ESP32 les vérifie de nouveau avant toute mutation.
 */
export function canEditConfiguration(machine) {
  return (
    machine.phase === "waiting" &&
    !machine.glass &&
    !machine.calibrating &&
    !machine.returns?.length &&
    machine.configurationAllowed !== false &&
    (!machine.remote || machine.connected)
  );
}

export function canPlaceGlass(machine, configuration) {
  return (
    machine.phase === "waiting" &&
    !machine.glass &&
    !machine.calibrating &&
    Boolean(machine.current) &&
    !configuration.unavailable(machine.recipe).length
  );
}
