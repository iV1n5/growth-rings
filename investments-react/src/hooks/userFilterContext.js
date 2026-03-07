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
      // Default: select only the current logged-in user
      if (current_user_id && userList.some((u) => u.id === current_user_id)) {
        setSelectedUserIds([current_user_id]);
      } else if (userList.length > 0) {
        setSelectedUserIds(userList.map((u) => u.id));
      }
    } catch (error) {
      console.error("Failed to fetch users:", error);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Query string fragment: "user_ids=1,2,3"
  const userIdsParam = selectedUserIds.length > 0 ? `user_ids=${selectedUserIds.join(",")}` : "";

  return (
    <UserFilterContext.Provider value={{ users, selectedUserIds, setSelectedUserIds, currentUserId, loaded, userIdsParam }}>
      {children}
    </UserFilterContext.Provider>
  );
}
