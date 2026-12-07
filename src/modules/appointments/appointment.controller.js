import nodemailer from "nodemailer";

// Create reusable transporter object using the default SMTP transport
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER, // Add this to .env (e.g., your gmail)
    pass: process.env.EMAIL_PASS, // Add this to .env (App Password, not your real password)
  },
});

// ... (keep createAppointment, createWorkerAppointment, etc.)

export const updateAppointmentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid appointment ID" });
    }

    const allowedStatuses = ["ACCEPTED", "REJECTED", "ATTENDED", "MISSED"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid appointment status" });
    }

    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) return res.status(404).json({ success: false, message: "Worker profile not found" });

    const appointment = await Appointment.findOne({ _id: id, healthcareWorker: worker._id })
      .populate("mother")
      .populate("facility");

    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    appointment.status = status;
    await appointment.save();

    // Send Email if the status is ACCEPTED
    if (status === "ACCEPTED" && appointment.mother?.email) {
      const mailOptions = {
        from: `"MamaCare+" <${process.env.EMAIL_USER}>`,
        to: appointment.mother.email,
        subject: "Appointment Confirmed - MamaCare+",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
            <h2 style="color: #00765d;">Appointment Confirmed!</h2>
            <p>Dear ${appointment.mother.fullName},</p>
            <p>Your appointment with <strong>Dr. ${worker.user.fullName || 'Doctor'}</strong> has been confirmed.</p>
            <div style="background-color: #f9f9f9; padding: 15px; border-radius: 8px; margin: 20px 0;">
              <p><strong>Date:</strong> ${new Date(appointment.scheduledAt).toLocaleDateString()}</p>
              <p><strong>Time:</strong> ${new Date(appointment.scheduledAt).toLocaleTimeString([], { timeStyle: 'short' })}</p>
              <p><strong>Facility:</strong> ${appointment.facility?.name || 'MamaCare Clinic'}</p>
            </div>
            <p>Please log in to your MamaCare+ dashboard if you need to message your doctor or reschedule.</p>
            <p>Best regards,<br/>The MamaCare+ Team</p>
          </div>
        `,
      };

      transporter.sendMail(mailOptions, (error, info) => {
        if (error) {
          console.log("Error sending email:", error);
        } else {
          console.log("Email sent:", info.response);
        }
      });
    }

    return res.status(200).json({ success: true, message: `Appointment ${status.toLowerCase()}`, appointment });

  } catch (error) {
    console.error("Update appointment status error:", error);
    return res.status(500).json({ success: false, message: "Unable to update appointment status" });
  }
};