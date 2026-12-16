import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '@/common/axios';

/** Sort a list of doctor objects alphabetically ascending (case-insensitive, natural numeric). */
export const sortDoctorsAscending = (list = []) =>
  [...list].sort((a, b) =>
    String(a?.name || '').trim().localeCompare(String(b?.name || '').trim(), undefined, {
      sensitivity: 'base',
      numeric: true,
    })
  );

// Async thunk to fetch doctors from the server
export const fetchDoctors = createAsyncThunk(
  'doctors/fetchDoctors',
  async () => {
    try {
      const response = await api.get('/doctors');
      return sortDoctorsAscending(response.data.doctors || []);
    } catch (error) {
      console.error('Error fetching doctors:', error);
      return [];
    }
  }
);

// Async thunk to fetch a doctor by ID
export const fetchDoctorById = createAsyncThunk(
  'doctors/fetchDoctorById',
  async (rawDoctorId) => {
    const doctorId =
      typeof rawDoctorId === 'object' && rawDoctorId !== null
        ? rawDoctorId._id
        : rawDoctorId;

    if (
      !doctorId ||
      doctorId === 0 ||
      String(doctorId) === '0' ||
      String(doctorId).trim().toLowerCase() === 'none'
    ) {
      return { _id: 'none', name: 'None', isNone: true };
    }

    try {
      const response = await api.get(`/doctor/${doctorId}`);
      if (response.data?.doctor === 'none') {
        return { _id: 'none', name: 'None', isNone: true };
      }
      return response.data.doctor;
    } catch (error) {
      console.error('Error fetching doctor by ID:', error);
      return null;
    }
  }
);

// Redux store added for doctor total count-Armaan Siddiqui
/**
 * @description: Async thunk to fetch the total count of all doctors.
 * This function makes a GET request to a new API endpoint to get the count.
 */
export const fetchTotalDoctorsCount = createAsyncThunk(
  'doctors/fetchTotalDoctorsCount',
  async (_, { rejectWithValue }) => {
    try {
      const response = await api.get('/doctors/count');
      return response.data.totalDoctors;
    } catch (error) {
      console.error('Error fetching total doctor count:', error);
      return rejectWithValue('Failed to fetch total doctor count');
    }
  }
);

// Creating the slice
const doctorsSlice = createSlice({
  name: 'doctors',
  initialState: {
    doctors: [],
    doctorDetails: null, // Store the details of a single doctor
    totalDoctors: 0, // State for storing the total count of doctors
    loading: false,
    error: null,
  },
  reducers: {
    clearDoctorDetails: (state) => {
      state.doctorDetails = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // Fetching all doctors
      .addCase(fetchDoctors.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchDoctors.fulfilled, (state, action) => {
        state.loading = false;
        state.doctors = action.payload;
      })
      .addCase(fetchDoctors.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message;
      })

      // Fetching a single doctor by ID
      .addCase(fetchDoctorById.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchDoctorById.fulfilled, (state, action) => {
        state.loading = false;
        state.doctorDetails = action.payload; // Store the doctor details
      })
      .addCase(fetchDoctorById.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message;
      })
      
      // Fetching the total count of doctors-Armaan Siddiqui
      .addCase(fetchTotalDoctorsCount.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchTotalDoctorsCount.fulfilled, (state, action) => {
        state.loading = false;
        state.totalDoctors = action.payload; // Store the total count
      })
      .addCase(fetchTotalDoctorsCount.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });
  },
});

export const { clearDoctorDetails } = doctorsSlice.actions;
export default doctorsSlice.reducer;
