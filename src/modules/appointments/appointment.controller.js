export const createAppointment = async (req, res) => {
  try {
    const { facilityId, scheduledAt, durationMinutes, reason } = req.body;

    // 1. Validate required fields (Removed healthcareWorkerId)
    if (!facilityId || !scheduledAt || !reason || !reason.trim()) {
      return res.status(400).json({ success: false, message: "Facility, date, and reason are required." });
    }

    // 2. Validate date
    const appointmentDate = new Date(scheduledAt);
    if (Number.isNaN(appointmentDate.getTime()) || appointmentDate <= new Date()) {
      return res.status(400).json({ success: false, message: "Appointment must be in the future" });
    }

    // 3. Validate facility exists
    const facility = await Facility.findOne({ _id: facilityId, isActive: true });
    if (!facility) {
      return res.status(404).json({ success: false, message: "Active facility not found" });
    }

    // 4. Create the appointment (Note: healthcareWorker is omitted)
    const appointment = await Appointment.create({
      mother: req.user.userId,
      facility: facilityId,
      scheduledAt: appointmentDate,
      durationMinutes: durationMinutes || 30,
      reason,
      status: "PENDING"
    });

    return res.status(201).json({ 
      success: true, 
      message: "Appointment requested successfully. Awaiting facility assignment.", 
      appointment 
    });
  } catch (error) {
    console.error("Create appointment error:", error.message);
    return res.status(500).json({ success: false, message: error.message || "Unable to create appointment" });
  }
};