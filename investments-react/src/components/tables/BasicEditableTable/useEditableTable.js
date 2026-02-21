import { useState, useCallback, useRef } from 'react';
import { Form, message } from 'antd';
import axiosService from "../../../helpers/axios";
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';

dayjs.extend(customParseFormat);

export const useEditableTable = ({
  apiEndpoints,
  onDataChange,
  focusIndex,
  columns = [],
  customSave,
  customEdit,
  customDelete,
  customUpdate,
  deleteContext=null,
  uniqueCheck = null,
  uniqueCheckMessage = null, // can be a string or array of field names
  autoHandleDates = true, 
  onSaveSuccess = null,
  onDeleteSuccess = null,

}) => {
  const [form] = Form.useForm();
  const [editingKey, setEditingKey] = useState("");
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [formErrors, setFormErrors] = useState({});
  const [clickedDataIndex, setClickedDataIndex] = useState(focusIndex);




  // Auto-detect date fields from columns
  const getDateFields = useCallback((cols) => {
    const dateFields = [];
    
    const processColumns = (columns) => {
      columns.forEach(column => {
        if (column.inputType === 'date' || column.inputType === 'datepicker') {
          dateFields.push(column.dataIndex);
        }
        if (column.children) {
          processColumns(column.children);
        }
      });
    };
    
    processColumns(cols);
    return dateFields;
  }, []);

  const convertDateToISO = useCallback((dateValue) => {
    const dateFormat = "DD.MM.YYYY"; // Adjust this format as needed
    if (!dateValue) return dateValue;
    
    if (dayjs.isDayjs(dateValue)) {
      return dateValue.format("YYYY-MM-DD");
    }
    
    if (typeof dateValue === "string") {
      const trimmed = dateValue.trim();
      let parsed = dayjs(trimmed, dateFormat, true);
      
      if (!parsed.isValid()) {
        const commonFormats = [
          "DD.MM.YYYY", "D.M.YYYY", "DD.M.YYYY", "D.MM.YYYY",
          "YYYY-MM-DD", "MM/DD/YYYY", "DD/MM/YYYY"
        ];
        
        for (const format of commonFormats) {
          parsed = dayjs(trimmed, format, true);
          if (parsed.isValid()) break;
        }
      }
      
      return parsed.isValid() ? parsed.format("YYYY-MM-DD") : dateValue;
    }
    
    return dateValue;
  }, []);

  const convertISOToDisplayFormat = useCallback((isoDateValue) => {
    
    const dateFormat = "DD.MM.YYYY"; // Adjust this format as needed
    if (!isoDateValue || !dateFormat) return isoDateValue;
    
    if (dayjs.isDayjs(isoDateValue)) {
      return isoDateValue.format(dateFormat);
    }
    
    if (typeof isoDateValue === "string") {
      const parsed = dayjs(isoDateValue, "YYYY-MM-DD", true);
      return parsed.isValid() ? parsed.format(dateFormat) : isoDateValue;
    }
    
    return isoDateValue;
  }, []);

  const createUrl = apiEndpoints.create;
  const getUpdateUrl = (id) => `${apiEndpoints.update}${id}/`;
  const getDeleteUrl = (id) => `${apiEndpoints.delete}${id}/`;

 const transformDataFORapi = useCallback((formData) => {
  const transformedData = { ...formData };
  
  columns.forEach(column => {
    // Only exclude readOnly fields and fields marked excludeFromSave
    // Do NOT exclude disabled fields - they should be sent to API
    if (column.readOnly || column.excludeFromSave) {
      delete transformedData[column.dataIndex];
      return;
    }
    
    if (column.foreignKey && formData[column.dataIndex] !== undefined) {
      const { valueField } = column.foreignKey;
      const formValue = formData[column.dataIndex];
      
      // Handle null values explicitly for foreign key fields
      if (formValue === null || formValue === undefined) {
        transformedData[valueField] = null;
      } else {
        // Set the API field name with the form value (which should be the ID)
        transformedData[valueField] = formValue;
      }
      
      // Remove the display field if it's different from value field
      if (column.dataIndex !== valueField) {
        delete transformedData[column.dataIndex];
      }
    }
    
    if ((column.inputType === 'checkbox' || column.inputType === 'switch') && formData[column.dataIndex] !== undefined) {
      // Ensure boolean value for API
      transformedData[column.dataIndex] = Boolean(formData[column.dataIndex]);
    }
  });
  // Transform empty strings to null for ALL fields
  Object.keys(transformedData).forEach(key => {
    if (transformedData[key] === "") {
      transformedData[key] = null;
    }
  });
  
  return transformedData;
}, [columns]);
    



  // Helper function to transform data from API (IDs -> display values)
  const transformDataFROMapi = useCallback((apiData) => {
    if (!Array.isArray(apiData)) return apiData;
    
    return apiData.map(record => {
      const transformedRecord = { ...record };
      
      columns.forEach(column => {
        if (column.foreignKey) {
          const { valueField, displayField } = column.foreignKey;
          const idValue = record[valueField];
          
          if (idValue !== undefined) {
            // Find the display value for this ID
            const matchingOption = column.options?.find(option => 
              option.value === idValue || option[valueField] === idValue
            );
            
            if (matchingOption) {
              transformedRecord[column.dataIndex] = matchingOption.label || matchingOption[displayField];
              // IMPORTANT: Store the ID value under the valueField name for disabled field access
              transformedRecord[valueField] = idValue;
              // Also store it as backup with _id suffix
              transformedRecord[`${column.dataIndex}_id`] = idValue;
            }
          }
        }
        if ((column.inputType === 'checkbox' || column.inputType === 'switch') && record[column.dataIndex] !== undefined) {
          // Ensure boolean value for form
          transformedRecord[column.dataIndex] = Boolean(record[column.dataIndex]);
        }
      });
      
      return transformedRecord;
    });
  }, [columns]);

  const isEditing = useCallback((record) => {
    return record.key === editingKey;
  }, [editingKey]);

  const edit = useCallback(async (record) => {
    if (record.key === editingKey) return;
    
    form.resetFields();
    
    // Transform record for form (ensure foreign key fields show correct values)
    let formValues = { ...record };
    
    columns.forEach(column => {
      if (column.foreignKey) {
        const { valueField, displayField } = column.foreignKey;
        // Get the stored ID value
        const idValue = record[`${column.dataIndex}_id`] || record[valueField];
        
        if (idValue !== undefined) {
          // For Select components, we need to set the ID value, not the display value
          // The Select will automatically show the corresponding label from options
          formValues[column.dataIndex] = idValue;
        }
      }
      if ((column.inputType === 'checkbox' || column.inputType === 'switch')) {
        formValues[column.dataIndex] = Boolean(record[column.dataIndex]);
      }
    });

    // Handle date fields automatically if enabled (AFTER formValues is initialized)
    if (autoHandleDates) {
      const dateFields = getDateFields(columns);
      dateFields.forEach(field => {
        if (formValues[field]) {
          formValues[field] = convertISOToDisplayFormat(formValues[field]);
        }
      });
    }

    if (customEdit) {
      formValues = customEdit(formValues, form);
    }
    
    form.setFieldsValue(formValues);
    setFormErrors({});
    setEditingKey(record.key);
  }, [editingKey, form, columns, autoHandleDates, getDateFields, customEdit]);

  const cancel = useCallback(() => {
    setEditingKey("");
    setData((currentData) => currentData.filter((item) => item.key !== -1));
    setFormErrors({});
  }, []);
  
  // const save = useCallback(async (key, formValues) => {
  //   console.log("getting here in save method");
   
  //   if (!key) return;
  //   console.log("key:", key);

  //   try {
  //     const row = formValues || await form.validateFields();
      
  //     // Find the current record being edited
  //     const currentRecord = data.find(record => record.key === key);
      
  //     const disabledFields = {};
  //     if (currentRecord) {
       
        
  //       columns.forEach(column => {
  //         // Skip readOnly fields - they should not be sent to API
  //         if (column.readOnly || column.excludeFromSave) {
  //           return;
  //         }
          
  //         let isDisabled = false;
          
  //         // Check if field is disabled
  //         if (typeof column.disabled === 'function') {
  //           isDisabled = column.disabled(currentRecord);
  //         } else if (column.disabled === true) {
  //           isDisabled = true;
  //         }
          
  //         if (isDisabled) {
  //           // For foreign key fields, we need to get the ID value
  //           if (column.foreignKey) {
  //             const { valueField } = column.foreignKey;
               
  //             // Try multiple ways to get the ID value
  //             const idValue = currentRecord[valueField] || 
  //                           currentRecord[`${column.dataIndex}_id`] || 
  //                           currentRecord[column.dataIndex];
              
  //             disabledFields[column.dataIndex] = idValue;
  //           } else {
  //             disabledFields[column.dataIndex] = currentRecord[column.dataIndex];
  //           }
  //         }
  //       });
        
       
  //     }
  //     const completeRow = {
  //       ...row,
  //       ...disabledFields
  //     };
      
  //     let processedRow = { ...completeRow };
  //     if (autoHandleDates) {
  //       const dateFields = getDateFields(columns);
  //       dateFields.forEach(field => {
  //         if (processedRow[field]) {
  //           processedRow[field] = convertDateToISO(processedRow[field]);
  //         }
  //       });
  //     }
      
  //     let transformedRow = transformDataFORapi(processedRow);
    

  //     if (customSave) {
  //       try {
  //         transformedRow = customSave(transformedRow, currentRecord);
  //       } catch (customSaveError) {
  //         // Handle customSave errors like uniqueness validation
  //         message.open({
  //           content: customSaveError.message,
  //           duration: 6,
  //           className: 'custom-error-message',
  //           closable: true,
  //           style: {
  //             marginTop: '25vh',
  //           },
  //         });
  //         return; // Exit early, don't proceed with save
  //       }
  //     }


  //     // Uniqueness validation using current data state
  //     if (uniqueCheck) {
  //       const fieldsToCheck = Array.isArray(uniqueCheck) ? uniqueCheck : [uniqueCheck];
  //       const errors = {};
        
  //       if (fieldsToCheck.length > 1) {
  //         // Combination check - check if the combination of ALL fields exists
  //         const duplicateExists = data.some(record => {
  //           if (record.key === key || record.key === -1) return false;
  //           // ALL fields must match for it to be a duplicate
  //           return fieldsToCheck.every(fieldName => 
  //             record[fieldName] === transformedRow[fieldName]
  //           );
  //         });
          
  //         if (duplicateExists) {
  //           const fieldNames = fieldsToCheck.join(" + ");
  //           const message = uniqueCheckMessage || `This combination of ${fieldNames} already exists.`;
  //           errors[fieldsToCheck[0]] = message;
  //         }
  //       } else {
  //         // Single field check - only when array has one element
  //         const fieldName = fieldsToCheck[0];
  //         const valueToCheck = transformedRow[fieldName];
          
  //         if (valueToCheck !== undefined && valueToCheck !== null && valueToCheck !== '') {
  //           const duplicateExists = data.some(record => 
  //             record.key !== key && 
  //             record.key !== -1 && 
  //             record[fieldName] === valueToCheck
  //           );
            
  //           if (duplicateExists) {
  //             const message = uniqueCheckMessage || `This ${fieldName} already exists. Please choose a different value.`;
  //             errors[fieldName] = message;
  //           }
  //         }
  //       }
        
  //       if (Object.keys(errors).length > 0) {
          
  //         const errorMessages = Object.values(errors);
  //         message.open({
  //           content: errorMessages[0],
  //           duration: 6,
  //           className: 'custom-error-message',
  //           closeable: true,
  //           style: {
  //             marginTop: '25vh',
  //           },
  //         });
                  
  //         return; 
  //       }
  //     }


  //     console.log("transformedRow", transformedRow);
      
  //     let savedRecord;
  //     if (key === -1) {
  //       if (!createUrl) throw new Error('Create URL not configured');
  //       const response = await axiosService.post(createUrl, transformedRow);
  //       savedRecord = response?.data?.grouped_data || response?.data;
  //     } else {
  //       // Use customUpdate if provided, similar to how customDelete is used
  //       if (customUpdate) {
  //         savedRecord = await customUpdate(key, transformedRow);
  //       } else {
  //         if (!getUpdateUrl) throw new Error('Update URL not configured');
  //         const response = await axiosService.patch(getUpdateUrl(key), transformedRow);
  //         savedRecord = response?.data?.grouped_data || response?.data;
  //       }
  //     }

  //     if (!savedRecord) {
  //       throw new Error('No data returned from server');
  //     }

  //     setEditingKey("");
  //     setFormErrors({});
      
  //     if (key === -1) {
  //       // After creating new record
  //       const newRecord = transformDataFROMapi([savedRecord])[0];
  //       const newDataWithRecord = [
  //         newRecord,
  //         ...data.filter(item => item.key !== -1)
  //       ];
  //       setData(newDataWithRecord);
  //       if (onDataChange) {
  //         onDataChange(newDataWithRecord);
  //       }
  //       // Call the success callback
  //       if (onSaveSuccess) {
  //         onSaveSuccess(savedRecord, 'create');
  //       }
  //     } else {
  //       // After updating existing record
  //       const updatedRecord = transformDataFROMapi([savedRecord])[0];
  //       const newData = data.map(item => 
  //         item.key === key ? updatedRecord : item
  //       );
  //       setData(newData);
  //       if (onDataChange) {
  //         onDataChange(newData);
  //       }
  //       // Call the success callback
  //       if (onSaveSuccess) {
  //         onSaveSuccess(savedRecord, 'update');
  //       }
  //     }
        
  //   } catch (error) {
  //     console.error('Save operation failed:', error);
      
  //     if (error.response?.data) {
  //       setFormErrors(error.response.data);
  //     } else {
  //       // Set a general error or show notification
  //       setFormErrors({ general: error.message || "Something went wrong while saving." });
  //     }
  //     return;
  //   }
  // }, [
  //   form, 
  //   createUrl, 
  //   getUpdateUrl, 
  //   transformDataFORapi, 
  //   transformDataFROMapi, 
  //   customSave, 
  //   customUpdate, // Make sure this is in the dependency array
  //   autoHandleDates, 
  //   getDateFields, 
  //   convertDateToISO, 
  //   data, 
  //   uniqueCheck, 
  //   uniqueCheckMessage,
  //   columns,
  //   setEditingKey,
  //   setFormErrors,
  //   setData,
  //   t, 
  //   onSaveSuccess,
  // ]);

 const save = useCallback(async (key, formValues) => {
  console.log("🔥 ===== SAVE OPERATION STARTED =====");
  console.log("🔍 SAVE - Input key:", key);
  console.log("🔍 SAVE - Input formValues:", formValues);
  console.log("🔍 SAVE - Current data length:", data.length);
  console.log("🔍 SAVE - Current data:", data);
  console.log("🔍 SAVE - Current editingKey:", editingKey);
  
  if (!key) {
    console.log("❌ SAVE - No key provided, exiting early");
    return;
  }
  
  console.log("✅ SAVE - Key validation passed");

  try {
    console.log("🔄 SAVE - Starting try block");
    
    // Form validation
    console.log("🔄 SAVE - Attempting form validation...");
    const row = formValues || await form.validateFields();
    console.log("✅ SAVE - Form validation successful");
    console.log("🔍 SAVE - Validated row data:", row);
    console.log("🔍 SAVE - Row keys:", Object.keys(row));
    
    // Find current record
    console.log("🔄 SAVE - Looking for current record with key:", key);
    const currentRecord = data.find(record => record.key === key);
    console.log("🔍 SAVE - Found current record:", currentRecord);
    
    if (!currentRecord) {
      console.log("❌ SAVE - No current record found for key:", key);
      console.log("🔍 SAVE - Available keys in data:", data.map(item => item.key));
      throw new Error(`No record found with key: ${key}`);
    }
    console.log("✅ SAVE - Current record found successfully");
    
    // Process disabled fields
    console.log("🔄 SAVE - Processing disabled fields...");
    const disabledFields = {};
    console.log("🔍 SAVE - Columns to process:", columns.length);
    
    if (currentRecord) {
      columns.forEach((column, index) => {
        console.log(`🔍 SAVE - Processing column ${index}:`, column.dataIndex);
        
        // Skip readOnly fields
        if (column.readOnly || column.excludeFromSave) {
          console.log(`⏭️ SAVE - Skipping column ${column.dataIndex} (readOnly/excludeFromSave)`);
          return;
        }
        
        let isDisabled = false;
        
        // Check if field is disabled
        if (typeof column.disabled === 'function') {
          console.log(`🔍 SAVE - Checking disabled function for ${column.dataIndex}`);
          isDisabled = column.disabled(currentRecord);
          console.log(`🔍 SAVE - Disabled function result for ${column.dataIndex}:`, isDisabled);
        } else if (column.disabled === true) {
          console.log(`🔍 SAVE - Column ${column.dataIndex} is disabled (static)`);
          isDisabled = true;
        }
        
        if (isDisabled) {
          console.log(`🔒 SAVE - Adding disabled field ${column.dataIndex}`);
          
          if (column.foreignKey) {
            const { valueField } = column.foreignKey;
            console.log(`🔍 SAVE - Foreign key column ${column.dataIndex}, valueField: ${valueField}`);
            
            const idValue = currentRecord[valueField] || 
                          currentRecord[`${column.dataIndex}_id`] || 
                          currentRecord[column.dataIndex];
            
            console.log(`🔍 SAVE - Foreign key value for ${column.dataIndex}:`, idValue);
            disabledFields[column.dataIndex] = idValue;
          } else {
            console.log(`🔍 SAVE - Regular disabled field ${column.dataIndex}:`, currentRecord[column.dataIndex]);
            disabledFields[column.dataIndex] = currentRecord[column.dataIndex];
          }
        }
      });
    }
    
    console.log("✅ SAVE - Disabled fields processed");
    console.log("🔍 SAVE - Disabled fields:", disabledFields);
    
    // Combine row and disabled fields
    console.log("🔄 SAVE - Combining row and disabled fields...");
    const completeRow = {
      ...row,
      ...disabledFields
    };
    console.log("✅ SAVE - Complete row created");
    console.log("🔍 SAVE - Complete row:", completeRow);
    console.log("🔍 SAVE - Complete row keys:", Object.keys(completeRow));
    
    // Process dates
    let processedRow = { ...completeRow };
    console.log("🔄 SAVE - Processing dates (autoHandleDates:", autoHandleDates, ")");
    
    if (autoHandleDates) {
      const dateFields = getDateFields(columns);
      console.log("🔍 SAVE - Date fields found:", dateFields);
      
      dateFields.forEach(field => {
        if (processedRow[field]) {
          console.log(`🔄 SAVE - Converting date field ${field}:`, processedRow[field]);
          processedRow[field] = convertDateToISO(processedRow[field]);
          console.log(`✅ SAVE - Converted date field ${field}:`, processedRow[field]);
        }
      });
    }
    
    console.log("✅ SAVE - Date processing complete");
    console.log("🔍 SAVE - Processed row:", processedRow);
    
    // Transform for API
    console.log("🔄 SAVE - Transforming data for API...");
    let transformedRow = transformDataFORapi(processedRow);
    console.log("✅ SAVE - API transformation complete");
    console.log("🔍 SAVE - Transformed row:", transformedRow);
    console.log("🔍 SAVE - Transformed row keys:", Object.keys(transformedRow));

    // Custom save function
    if (customSave) {
      console.log("🔄 SAVE - Applying custom save function...");
      console.log("🔍 SAVE - Input to customSave:", transformedRow);
      console.log("🔍 SAVE - Current record for customSave:", currentRecord);
      
      try {
        transformedRow = customSave(transformedRow, currentRecord);
        console.log("✅ SAVE - Custom save function successful");
        console.log("🔍 SAVE - Output from customSave:", transformedRow);
        console.log("🔍 SAVE - CustomSave output keys:", Object.keys(transformedRow));
      } catch (customSaveError) {
        console.log("❌ SAVE - Custom save function error:", customSaveError);
        console.log("❌ SAVE - Custom save error message:", customSaveError.message);
        console.log("❌ SAVE - Custom save error stack:", customSaveError.stack);
        
        message.open({
          content: customSaveError.message,
          duration: 6,
          className: 'custom-error-message',
          closable: true,
          style: {
            marginTop: '25vh',
          },
        });
        return;
      }
    } else {
      console.log("ℹ️ SAVE - No custom save function provided");
    }

    // Uniqueness validation
    if (uniqueCheck) {
      console.log("🔄 SAVE - Performing uniqueness validation...");
      console.log("🔍 SAVE - Unique check fields:", uniqueCheck);
      console.log("🔍 SAVE - Unique check message:", uniqueCheckMessage);
      
      const fieldsToCheck = Array.isArray(uniqueCheck) ? uniqueCheck : [uniqueCheck];
      const errors = {};
      
      if (fieldsToCheck.length > 1) {
        console.log("🔍 SAVE - Combination uniqueness check");
        const duplicateExists = data.some(record => {
          if (record.key === key || record.key === -1) return false;
          return fieldsToCheck.every(fieldName => 
            record[fieldName] === transformedRow[fieldName]
          );
        });
        
        if (duplicateExists) {
          const fieldNames = fieldsToCheck.join(" + ");
          const message = uniqueCheckMessage || `This combination of ${fieldNames} already exists.`;
          errors[fieldsToCheck[0]] = message;
        }
      } else {
        console.log("🔍 SAVE - Single field uniqueness check");
        const fieldName = fieldsToCheck[0];
        const valueToCheck = transformedRow[fieldName];
        console.log(`🔍 SAVE - Checking uniqueness for ${fieldName}:`, valueToCheck);
        
        if (valueToCheck !== undefined && valueToCheck !== null && valueToCheck !== '') {
          const duplicateExists = data.some(record => {
            console.log(`🔍 SAVE - Comparing with record key ${record.key}, value:`, record[fieldName]);
            return record.key !== key && 
                   record.key !== -1 && 
                   record[fieldName] === valueToCheck;
          });
          
          console.log(`🔍 SAVE - Duplicate exists for ${fieldName}:`, duplicateExists);
          
          if (duplicateExists) {
            const message = uniqueCheckMessage || `This ${fieldName} already exists. Please choose a different value.`;
            errors[fieldName] = message;
          }
        }
      }
      
      if (Object.keys(errors).length > 0) {
        console.log("❌ SAVE - Uniqueness validation failed:", errors);
        const errorMessages = Object.values(errors);
        message.open({
          content: errorMessages[0],
          duration: 6,
          className: 'custom-error-message',
          closeable: true,
          style: {
            marginTop: '25vh',
          },
        });
        return; 
      }
      
      console.log("✅ SAVE - Uniqueness validation passed");
    } else {
      console.log("ℹ️ SAVE - No uniqueness validation configured");
    }

    console.log("🔄 SAVE - Final transformed row before API call:", transformedRow);
    
    // API call
    let savedRecord;
    if (key === -1) {
      console.log("🔄 SAVE - Creating new record (key === -1)");
      console.log("🔍 SAVE - Create URL:", createUrl);
      
      if (!createUrl) {
        console.log("❌ SAVE - No create URL configured");
        throw new Error('Create URL not configured');
      }
      
      console.log("🔄 SAVE - Making POST request to:", createUrl);
      console.log("🔍 SAVE - POST data:", transformedRow);
      
      const response = await axiosService.post(createUrl, transformedRow);
      console.log("✅ SAVE - POST request successful");
      console.log("🔍 SAVE - POST response:", response);
      console.log("🔍 SAVE - POST response data:", response?.data);
      
      savedRecord = response?.data?.grouped_data || response?.data;
      console.log("🔍 SAVE - Extracted saved record:", savedRecord);
      
    } else {
      console.log("🔄 SAVE - Updating existing record (key !== -1)");
      console.log("🔍 SAVE - Update key:", key);
      
      if (customUpdate) {
        console.log("🔄 SAVE - Using custom update function");
        savedRecord = await customUpdate(key, transformedRow);
        console.log("✅ SAVE - Custom update successful");
        console.log("🔍 SAVE - Custom update result:", savedRecord);
      } else {
        console.log("🔄 SAVE - Using standard PATCH update");
        const updateUrl = getUpdateUrl(key);
        console.log("🔍 SAVE - Update URL:", updateUrl);
        
        if (!getUpdateUrl) {
          console.log("❌ SAVE - No update URL configured");
          throw new Error('Update URL not configured');
        }
        
        console.log("🔄 SAVE - Making PATCH request to:", updateUrl);
        console.log("🔍 SAVE - PATCH data:", transformedRow);
        
        const response = await axiosService.patch(updateUrl, transformedRow);
        console.log("✅ SAVE - PATCH request successful");
        console.log("🔍 SAVE - PATCH response:", response);
        console.log("🔍 SAVE - PATCH response data:", response?.data);
        
        savedRecord = response?.data?.grouped_data || response?.data;
        console.log("🔍 SAVE - Extracted saved record:", savedRecord);
      }
    }

    if (!savedRecord) {
      console.log("❌ SAVE - No saved record returned from server");
      throw new Error('No data returned from server');
    }
    
    console.log("✅ SAVE - Saved record validated");

    // Update state
    console.log("🔄 SAVE - Updating component state...");
    setEditingKey("");
    setFormErrors({});
    console.log("✅ SAVE - Editing key and form errors cleared");
    
    if (key === -1) {
      console.log("🔄 SAVE - Processing new record state update");
      const newRecord = transformDataFROMapi([savedRecord])[0];
      console.log("🔍 SAVE - Transformed new record:", newRecord);
      
      const newDataWithRecord = [
        newRecord,
        ...data.filter(item => item.key !== -1)
      ];
      console.log("🔍 SAVE - New data array:", newDataWithRecord);
      
      setData(newDataWithRecord);
      if (onDataChange) {
        console.log("🔄 SAVE - Calling onDataChange callback");
        onDataChange(newDataWithRecord);
      }
      
      if (onSaveSuccess) {
        console.log("🔄 SAVE - Calling onSaveSuccess callback (create)");
        onSaveSuccess(savedRecord, 'create');
      }
    } else {
      console.log("🔄 SAVE - Processing existing record state update");
      const updatedRecord = transformDataFROMapi([savedRecord])[0];
      console.log("🔍 SAVE - Transformed updated record:", updatedRecord);
      
      const newData = data.map(item => 
        item.key === key ? updatedRecord : item
      );
      console.log("🔍 SAVE - Updated data array:", newData);
      
      setData(newData);
      if (onDataChange) {
        console.log("🔄 SAVE - Calling onDataChange callback");
        onDataChange(newData);
      }
      
      if (onSaveSuccess) {
        console.log("🔄 SAVE - Calling onSaveSuccess callback (update)");
        onSaveSuccess(savedRecord, 'update');
      }
    }
    
    console.log("🎉 ===== SAVE OPERATION COMPLETED SUCCESSFULLY =====");
      
  } catch (error) {
    console.log("🔥 ===== SAVE OPERATION FAILED =====");
    console.error('❌ SAVE - Save operation failed:', error);
    console.error('❌ SAVE - Error name:', error.name);
    console.error('❌ SAVE - Error message:', error.message);
    console.error('❌ SAVE - Error stack:', error.stack);
    
    if (error.response) {
      console.error('❌ SAVE - HTTP Response error');
      console.error('❌ SAVE - Response status:', error.response.status);
      console.error('❌ SAVE - Response statusText:', error.response.statusText);
      console.error('❌ SAVE - Response headers:', error.response.headers);
      console.error('❌ SAVE - Response data:', error.response.data);
      console.error('❌ SAVE - Response config:', error.response.config);
      
      setFormErrors(error.response.data);
    } else if (error.request) {
      console.error('❌ SAVE - Network/Request error');
      console.error('❌ SAVE - Request:', error.request);
      setFormErrors({ general: "Network error - please check your connection" });
    } else {
      console.error('❌ SAVE - General error');
      setFormErrors({ general: error.message || "Something went wrong while saving." });
    }
    
    console.log("🔥 ===== SAVE OPERATION ERROR HANDLING COMPLETE =====");
    return;
  }
}, [
  form, 
  createUrl, 
  getUpdateUrl, 
  transformDataFORapi, 
  transformDataFROMapi, 
  customSave, 
  customUpdate,
  autoHandleDates, 
  getDateFields, 
  data, 
  uniqueCheck, 
  uniqueCheckMessage,
  columns,
  setEditingKey,
  setFormErrors,
  setData,
  
  onSaveSuccess,
]);
  const add = useCallback(async () => {
    const addRecord = data.findIndex((item) => item.key === -1);
    if (addRecord > -1) return;

    await save(editingKey);
    
    const defaults = {};
    columns.forEach(column => {
      if (column.defaultValue !== undefined) {
        defaults[column.dataIndex] = typeof column.defaultValue === 'function' ? column.defaultValue() : column.defaultValue;
      }
    });
    const newData = [{ key: -1, ...defaults }, ...data];
    form.resetFields();
    setFormErrors({});
    setData(newData);
    edit(newData[0]);
  }, [data, form, save, editingKey, edit]);

  
  const deleteRecord = useCallback(async (key) => {
  if (!key) return;

  try {
    
    // Use custom delete function if provided
    if (customDelete) {
      await customDelete(key);
    } else {
      // Original delete logic
      let deleteUrl = getDeleteUrl(key);
      // Add context parameter if provided
      if (deleteContext) {
        const separator = deleteUrl.includes('?') ? '&' : '?';
        if (typeof deleteContext === 'object') {
          const params = new URLSearchParams();
          if (deleteContext.selectedYear) params.append('year', deleteContext.selectedYear);
          if (deleteContext.selectedWeek) params.append('delivery_week', deleteContext.selectedWeek);
          if (deleteContext.selectedDay) params.append('delivery_day', deleteContext.selectedDay);
          deleteUrl = `${deleteUrl}${separator}${params.toString()}`;
        } else {
          deleteUrl = `${deleteUrl}${separator}delete_context=${deleteContext}`;
        }
      }
      await axiosService.delete(deleteUrl);
    }

    const newData = data.filter((item) => item.key !== key);
    setData(newData);
    if (onDataChange) {
      onDataChange(newData);
    }
    if (onDeleteSuccess) {
        onDeleteSuccess(key);
      }
  } catch (error) {
    console.error("Delete operation failed:", error); // Change this to console.error
    console.error("Error details:", error.response?.data); // Add error details
    console.error("Error status:", error.response?.status); // Add error status
    throw error; // Re-throw the error so it can be handled properly
  }
}, [data, getDeleteUrl, onDataChange, deleteContext, customDelete, onDeleteSuccess]);



  const setDataWithTransform = useCallback((newData) => {
    if (typeof newData === 'function') {
      setData(currentData => {
        const result = newData(currentData);
        return Array.isArray(result) ? transformDataFROMapi(result) : result;
      });
    } else {
      setData(Array.isArray(newData) ? transformDataFROMapi(newData) : newData);
    }
  }, [transformDataFROMapi]);

 

  return {
    form,
    data,
    dataLength: data.length,
    setDataWithTransform,
    loading,
    setLoading,
    editingKey,
    formErrors,
    clickedDataIndex,
    setClickedDataIndex,
    isEditing,
    edit,
    cancel,
    save,
    add,
    deleteRecord,
  };
};
