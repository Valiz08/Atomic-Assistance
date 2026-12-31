import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { ISession } from "../store.interface";

const initialState = {
    session: null as ISession | null,
}

export const appSlice = createSlice({
    name: 'app',
    initialState: initialState,
    reducers: {
        auth: (state, action: PayloadAction<ISession | null>) => {
            state.session = action.payload;
        }
    }
})
export const { 
    auth 
} = appSlice.actions;
export default appSlice.reducer;