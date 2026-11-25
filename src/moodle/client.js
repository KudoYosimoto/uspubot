const axios = require("axios");
const env = require("../config/env");

function serializeParams(params) {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null) continue;

    if (Array.isArray(value)) {
      const baseKey = key.replace(/\[\]$/, "");
      value.forEach((item, index) => {
        search.append(`${baseKey}[${index}]`, String(item));
      });
      continue;
    }

    search.append(key, String(value));
  }

  return search.toString();
}

class MoodleClient {
  constructor(token) {
    if (!token) {
      throw new Error("Moodle token is required");
    }

    this.token = token;

    this.api = axios.create({
      baseURL: `${env.moodleUrl}/webservice/rest/server.php`,
      timeout: 60000,
      params: {
        wstoken: token,
        moodlewsrestformat: "json",
      },
      paramsSerializer: serializeParams,
    });
  }

  async call(functionName, params = {}) {
    try {
      const response = await this.api.get("", {
        params: {
          wsfunction: functionName,
          ...params,
        },
      });

      const data = response.data;

      if (data?.exception) {
        throw new Error(
          `Moodle API: ${data.message || data.exception}`
        );
      }

      return data;
    } catch (error) {
      if (error.response) {
        throw new Error(
          `Moodle HTTP ${error.response.status}: ${error.message}`
        );
      }

      throw error;
    }
  }

  async getSiteInfo() {
    return this.call("core_webservice_get_site_info");
  }

  async getCourses() {
    const siteInfo = await this.getSiteInfo();

    return this.call("core_enrol_get_users_courses", {
      userid: siteInfo.userid,
    });
  }

  async getAssignments(courseIds = []) {
    return this.call("mod_assign_get_assignments", {
      courseids: courseIds,
    });
  }
}

module.exports = MoodleClient;
