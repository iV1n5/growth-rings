import React, { useContext, useState, useCallback, useEffect } from "react";
import axiosService from "../helpers/axios";

const UserFilterContext = React.createContext();

export function useUserFilter() {
  return useContext(UserFilterContext);
}

export function UserFilterProvider({ children }) {
  const [users, setUsers] = useState([]);
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [loaded, setLoaded] = useState(false);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await axiosService.get("nala/api/users-list/");
      const { users: userList, current_user_id } = res.data;
      setUsers(userList);
      setCurrentUserId(current_user_id);
      // Default: empty selection = all users
    } catch (error) {
      console.error("Failed to fetch users:", error);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // When empty, resolve to all user IDs (empty = all users)
  const effectiveUserIds = selectedUserIds.length > 0 ? selectedUserIds : users.map((u) => u.id);
  const userIdsParam = effectiveUserIds.length > 0 ? `user_ids=${effectiveUserIds.join(",")}` : "";

  return (
    <UserFilterContext.Provider value={{ users, selectedUserIds, setSelectedUserIds, effectiveUserIds, currentUserId, loaded, userIdsParam }}>
      {children}
    </UserFilterContext.Provider>
  );
}
