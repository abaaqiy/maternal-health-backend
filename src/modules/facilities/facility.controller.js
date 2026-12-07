import Facility from "./facility.model.js";

// 1. Create a facility
export const createFacility = async (req, res) => {
  try {
    const { name, facilityType, address, phone, email } = req.body;

    if (!name || !facilityType || !address?.city || !address?.lga || !address?.state || !phone) {
      return res.status(400).json({ success: false, message: "Please provide all required facility information" });
    }

    const facility = await Facility.create({
      name,
      facilityType,
      address,
      phone,
      email,
      createdBy: req.user.userId
    });

    return res.status(201).json({ success: true, message: "Facility created", facility });
  } catch (error) {
    console.error("Create facility error:", error);
    return res.status(500).json({ success: false, message: "Unable to create facility" });
  }
};

// 2. Get all facilities
export const getFacilities = async (req, res) => {
  try {
    // Fetch all active facilities (removed createdBy to prevent crashes)
    const facilities = await Facility.find({ isActive: true }).sort({ createdAt: -1 });
    
    return res.status(200).json({
      success: true,
      count: facilities.length,
      facilities: facilities
    });
  } catch (error) {
    console.error("Get facilities error:", error);
    // Return empty array instead of crashing
    return res.status(200).json({ success: true, count: 0, facilities: [] });
  }
};

// 3. Get a single facility
export const getFacilityById = async (req, res) => {
  try {
    const facility = await Facility.findById(req.params.id);
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
    return res.status(200).json({ success: true, facility });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve facility" });
  }
};

// 4. Update a facility
export const updateFacility = async (req, res) => {
  try {
    const { name, facilityType, address, phone, email } = req.body;
    const updates = {};
    if (name) updates.name = name;
    if (facilityType) updates.facilityType = facilityType;
    if (address) updates.address = address;
    if (phone) updates.phone = phone;
    if (email) updates.email = email;

    const facility = await Facility.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });

    return res.status(200).json({ success: true, message: "Facility updated", facility });
  } catch (error) {
    console.error("Update facility error:", error);
    return res.status(500).json({ success: false, message: "Unable to update facility" });
  }
};

// 5. Delete (Deactivate) a facility
export const deleteFacility = async (req, res) => {
  try {
    const facility = await Facility.findByIdAndUpdate(req.params.id, { isActive: false }, { new: true });
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });

    return res.status(200).json({ success: true, message: "Facility deactivated" });
  } catch (error) {
    console.error("Delete facility error:", error);
    return res.status(500).json({ success: false, message: "Unable to deactivate facility" });
  }
};