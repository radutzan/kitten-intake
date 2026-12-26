/**
 * Schedule Manager Module - Medication schedule generation
 * Handles generation and management of medication schedules for foster care
 */

class ScheduleManager {
    constructor(appState) {
        this.appState = appState;
    }

    generateSchedule(kittens) {
        const schedules = [];

        kittens.forEach(kitten => {
            const schedule = {
                kittenId: kitten.id,
                kittenName: kitten.name,
                medications: {}
            };

            // Medications start tomorrow if given at intake, today if not given
            const givenStartOffset = 1;  // Start tomorrow if given at intake
            const notGivenStartOffset = 0;  // Start today if not given at intake

            // Helper to check if medication is skipped (disabled)
            const medStatus = kitten.medicationStatus || {};
            const isSkipped = (med) => medStatus[med] === Constants.STATUS.SKIP;
            const outOfRangeString = this.appState.getOutOfRangeString();

            // A multi-day course's first dose, given at intake, shows on the
            // checklist as a pre-checked box on the intake date. Kept apart from
            // `days` so the "Start on" picker only moves the doses still to give.
            // One-time doses given at intake stay off the checklist.
            const intakeDays = this.generateDaysFromToday(1, 0);

            // Build medications in Constants.MEDICATIONS order so iteration
            // order matches the form everywhere (Object.entries preserves insertion order)
            Constants.MEDICATIONS.forEach(med => {
                if (med === 'flea') {
                    // Topical schedule logic
                    if (kitten.topical !== 'none' && kitten.doses.topical !== outOfRangeString && kitten.doses.topical > 0) {
                        const fleaStatus = kitten.medicationStatus ? kitten.medicationStatus.flea : (kitten.fleaGiven ? 'done' : 'todo');

                        if (fleaStatus === 'delay') {
                            const fleaDelayOffset = 2;
                            schedule.medications.topical = {
                                type: kitten.topical,
                                dose: kitten.doses.topical,
                                days: this.generateDaysFromToday(1, fleaDelayOffset)
                            };
                        } else if (fleaStatus === 'todo') {
                            schedule.medications.topical = {
                                type: kitten.topical,
                                dose: kitten.doses.topical,
                                days: this.generateDaysFromToday(1, notGivenStartOffset)
                            };
                        }
                        // If fleaStatus === 'done' or 'skip', no schedule entry
                    }
                } else if (med === 'panacur') {
                    if (!isSkipped('panacur')) {
                        const panacurRemainingDays = kitten.day1Given.panacur ?
                            (kitten.panacurDays - 1) : kitten.panacurDays;
                        const panacurOffset = kitten.day1Given.panacur ? givenStartOffset : notGivenStartOffset;

                        if (panacurRemainingDays > 0) {
                            schedule.medications.panacur = {
                                dose: kitten.doses.panacur,
                                days: this.generateDaysFromToday(panacurRemainingDays, panacurOffset),
                                doneDays: kitten.day1Given.panacur ? intakeDays : []
                            };
                        }
                    }
                } else if (med === 'ponazuril') {
                    if (!isSkipped('ponazuril')) {
                        const ponazurilRemainingDays = kitten.day1Given.ponazuril ?
                            (kitten.ponazurilDays - 1) : kitten.ponazurilDays;
                        const ponazurilOffset = kitten.day1Given.ponazuril ? givenStartOffset : notGivenStartOffset;

                        if (ponazurilRemainingDays > 0) {
                            schedule.medications.ponazuril = {
                                dose: kitten.doses.ponazuril,
                                days: this.generateDaysFromToday(ponazurilRemainingDays, ponazurilOffset),
                                doneDays: kitten.day1Given.ponazuril ? intakeDays : []
                            };
                        }
                    }
                } else if (med === 'drontal') {
                    if (!isSkipped('drontal') && !kitten.day1Given.drontal && kitten.doses.drontal !== outOfRangeString) {
                        schedule.medications.drontal = {
                            type: kitten.drontalType || 'droncit',
                            dose: kitten.doses.drontal,
                            days: this.generateDaysFromToday(1, notGivenStartOffset)
                        };
                    }
                } else if (med === 'nexgard') {
                    if (!isSkipped('nexgard') && !kitten.day1Given.nexgard && kitten.doses.nexgard !== outOfRangeString) {
                        schedule.medications.nexgard = {
                            dose: kitten.doses.nexgard,
                            days: this.generateDaysFromToday(1, notGivenStartOffset)
                        };
                    }
                } else if (med === 'pyrantel') {
                    if (!isSkipped('pyrantel') && !kitten.day1Given.pyrantel) {
                        schedule.medications.pyrantel = {
                            dose: kitten.doses.pyrantel,
                            days: this.generateDaysFromToday(1, notGivenStartOffset)
                        };
                    }
                } else if (med === 'capstar') {
                    if (!isSkipped('capstar') && kitten.day1Given && kitten.day1Given.capstar === false) {
                        schedule.medications.capstar = {
                            dose: '1 tablet',
                            days: this.generateDaysFromToday(1, notGivenStartOffset)
                        };
                    }
                }
            });

            // Medications added with "+ Add Medication" go after the built-ins
            if (window.CustomMeds) {
                CustomMeds.addToSchedule(schedule, kitten, (numDays, offset) => this.generateDaysFromToday(numDays, offset));
            }

            schedules.push(schedule);
        });
        
        return schedules;
    }

    generateDaysFromToday(numDays, startOffset = 0) {
        const today = this.appState.constructor.getIntakeDate();
        const days = [];
        
        for (let i = 0; i < numDays; i++) {
            const date = new Date(today);
            date.setDate(today.getDate() + startOffset + i);
            days.push(this.appState.constructor.formatDate(date));
        }
        
        return days;
    }

    /**
     * Shift every schedule so the first checklist day lands on startISO,
     * keeping the spacing between days. No-op when startISO is null.
     * @param {Array} schedules - Schedules from generateSchedule (modified in place)
     * @param {string|null} startISO - Desired first day as YYYY-MM-DD
     * @returns {Array} The same schedules
     */
    shiftToStart(schedules, startISO) {
        const allDays = this.getAllScheduleDays(schedules);
        if (!startISO || allDays.length === 0) return schedules;

        const parseISO = (iso) => {
            const [year, month, day] = iso.split('-').map(Number);
            return new Date(year, month - 1, day);
        };
        const shiftDays = Math.round((parseISO(startISO) - parseISO(AppState.dayToISO(allDays[0]))) / 86400000);
        if (shiftDays === 0) return schedules;

        schedules.forEach(schedule => {
            Object.values(schedule.medications).forEach(med => {
                med.days = med.days.map(day => {
                    const date = parseISO(AppState.dayToISO(day));
                    date.setDate(date.getDate() + shiftDays);
                    return this.appState.constructor.formatDate(date);
                });
            });
        });
        return schedules;
    }

    /**
     * @param {Array} schedules
     * @param {boolean} [includeDone=false] - Also include doses already given at intake
     */
    getAllScheduleDays(schedules, includeDone = false) {
        const allDays = new Set();
        
        schedules.forEach(schedule => {
            Object.values(schedule.medications).forEach(med => {
                med.days.forEach(day => allDays.add(day));
                if (includeDone) (med.doneDays || []).forEach(day => allDays.add(day));
            });
        });
        
        const sortedDays = Array.from(allDays).sort((a, b) => {
            return new Date(a) - new Date(b);
        });
        
        return sortedDays;
    }

    /**
     * Calculate remaining medication amounts for foster care
     * @param {object} kitten - Kitten object with medication info
     * @returns {object} Object containing remaining amounts for each medication
     */
    calculateRemainingMedications(kitten) {
        // Helper to check if medication is skipped (disabled)
        const medStatus = kitten.medicationStatus || {};
        const isSkipped = (med) => medStatus[med] === Constants.STATUS.SKIP;

        // Panacur: 0 if skipped, otherwise calculate remaining
        const panacurRemaining = isSkipped('panacur') ? 0 :
            (kitten.day1Given.panacur ? (kitten.panacurDays - 1) : kitten.panacurDays);

        // Ponazuril: 0 if skipped, otherwise calculate remaining
        const ponazurilRemaining = isSkipped('ponazuril') ? 0 :
            (kitten.day1Given.ponazuril ? (kitten.ponazurilDays - 1) : kitten.ponazurilDays);

        const panacurTotal = kitten.doses.panacur * panacurRemaining;
        const ponazurilTotal = kitten.doses.ponazuril * ponazurilRemaining;

        // Topical: 0 if skipped, otherwise calculate if not given at intake
        let topicalAmount = 0;
        if (!isSkipped('flea') && kitten.topical !== 'none' && !kitten.fleaGiven) {
            const outOfRangeString = this.appState.getOutOfRangeString();
            topicalAmount = kitten.doses.topical === outOfRangeString ? 0 : kitten.doses.topical;
        }

        // Droncit/Drontal: 0 if skipped, otherwise 1 dose if not given at center
        const drontalAmount = isSkipped('drontal') ? 0 :
            (kitten.day1Given.drontal ? 0 : 1);

        // NexGard Combo: 0 if skipped/out of range, otherwise dose mL if not given at center
        const nexgardAmount = (isSkipped('nexgard') || kitten.doses.nexgard === this.appState.getOutOfRangeString()) ? 0 :
            ((kitten.day1Given && kitten.day1Given.nexgard) ? 0 : kitten.doses.nexgard);

        // Pyrantel: 0 if skipped, otherwise 1 dose if not given at center
        const pyrantelAmount = isSkipped('pyrantel') ? 0 :
            (kitten.day1Given.pyrantel ? 0 : kitten.doses.pyrantel);

        // Capstar: 0 if skipped, otherwise 1 tablet if not given at center
        const capstarAmount = isSkipped('capstar') ? 0 :
            ((kitten.day1Given && kitten.day1Given.capstar === false) ? 1 : 0);

        return {
            panacur: {
                remaining: panacurRemaining,
                total: panacurTotal
            },
            ponazuril: {
                remaining: ponazurilRemaining,
                total: ponazurilTotal
            },
            topical: {
                amount: topicalAmount,
                type: kitten.topical
            },
            drontal: {
                amount: drontalAmount
            },
            nexgard: {
                amount: nexgardAmount
            },
            capstar: {
                amount: capstarAmount
            },
            pyrantel: {
                amount: pyrantelAmount
            }
        };
    }

    /**
     * Get schedule summary for a specific kitten
     * @param {object} kitten - Kitten object
     * @returns {array} Array of medication schedule items
     */
    getKittenScheduleSummary(kitten) {
        const remaining = this.calculateRemainingMedications(kitten);
        const summary = [];
        const outOfRangeString = this.appState.getOutOfRangeString();

        // Build summary in Constants.MEDICATIONS order (matches form)
        Constants.MEDICATIONS.forEach(med => {
            if (med === 'flea') {
                if (remaining.topical.amount > 0) {
                    const topicalName = remaining.topical.type === 'revolution' ? 'Revolution' : 'Advantage II';
                    summary.push({
                        medication: topicalName,
                        dose: AppState.formatDose(remaining.topical.amount) + ' mL',
                        days: 1
                    });
                }
            } else if (med === 'capstar') {
                if (remaining.capstar && remaining.capstar.amount > 0) {
                    summary.push({
                        medication: 'Capstar',
                        dose: '1 tablet',
                        days: 1,
                        total: '1 tablet'
                    });
                }
            } else if (med === 'panacur') {
                if (remaining.panacur.remaining > 0) {
                    summary.push({
                        medication: 'Panacur',
                        dose: AppState.formatDose(kitten.doses.panacur) + ' mL',
                        days: remaining.panacur.remaining,
                        total: AppState.formatDose(remaining.panacur.total) + ' mL total'
                    });
                }
            } else if (med === 'ponazuril') {
                if (remaining.ponazuril.remaining > 0) {
                    summary.push({
                        medication: 'Ponazuril',
                        dose: AppState.formatDose(kitten.doses.ponazuril) + ' mL',
                        days: remaining.ponazuril.remaining,
                        total: AppState.formatDose(remaining.ponazuril.total) + ' mL total'
                    });
                }
            } else if (med === 'drontal') {
                if (remaining.drontal.amount > 0 && kitten.doses.drontal !== outOfRangeString) {
                    const isTablet = kitten.drontalType === 'drontal';
                    const doseStr = isTablet
                        ? kitten.doses.drontal + ' tablet(s)'
                        : AppState.formatDose(kitten.doses.drontal) + ' mL';
                    summary.push({
                        medication: isTablet ? 'Drontal' : 'Droncit',
                        dose: doseStr,
                        days: 1,
                        total: doseStr
                    });
                }
            } else if (med === 'nexgard') {
                if (remaining.nexgard && remaining.nexgard.amount > 0) {
                    summary.push({
                        medication: 'NexGard Combo',
                        dose: AppState.formatDose(kitten.doses.nexgard) + ' mL',
                        days: 1,
                        total: AppState.formatDose(remaining.nexgard.amount) + ' mL'
                    });
                }
            } else if (med === 'pyrantel') {
                if (remaining.pyrantel && remaining.pyrantel.amount > 0) {
                    summary.push({
                        medication: 'Pyrantel',
                        dose: AppState.formatDose(kitten.doses.pyrantel) + ' mL',
                        days: 1,
                        total: AppState.formatDose(remaining.pyrantel.amount) + ' mL'
                    });
                }
            }
        });

        return summary;
    }
}

// Export to global namespace
window.ScheduleManager = ScheduleManager;