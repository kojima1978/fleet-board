BEGIN;

ALTER TABLE "Vehicle"
  DROP CONSTRAINT "Vehicle_fuel_check",
  ADD CONSTRAINT "Vehicle_fuel_check" CHECK ("fuelLevel" IS NULL OR "fuelLevel" BETWEEN 0 AND 6);

ALTER TABLE "Trip"
  DROP CONSTRAINT "Trip_return_fuel_check",
  DROP CONSTRAINT "Trip_previous_fuel_check",
  ADD CONSTRAINT "Trip_return_fuel_check" CHECK ("returnFuelLevel" IS NULL OR "returnFuelLevel" BETWEEN 0 AND 6),
  ADD CONSTRAINT "Trip_previous_fuel_check" CHECK ("previousFuelLevel" IS NULL OR "previousFuelLevel" BETWEEN 0 AND 6);

ALTER TABLE "FuelReturnNotice"
  DROP CONSTRAINT "FuelReturnNotice_level_check",
  ADD CONSTRAINT "FuelReturnNotice_level_check" CHECK ("level" BETWEEN 0 AND 6);

COMMIT;
